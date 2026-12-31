import React, { lazy, Suspense, useCallback, useEffect, useRef, useState, startTransition } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { useItemVote } from "../../hooks/useItemVote";
import { SublineModerationLink } from "../ModerationAnchors";
import { apiFetch, isAbortError } from "../../lib/apiClient";
import { getApiBase } from "../../lib/apiBase";
import { pathPrefixForCategoryKey, titleForCategory } from "../../lib/categoryInstances";
import {
  CLIENT_FEED_FRESH_MS,
  FEED_PAGE_SIZE,
  fetchFeedPage,
  invalidateAllCachedFeeds,
  markFeedMutated,
  prefetchStoryRoute,
  readCachedFeed,
  seedCachedItem,
  type CategoryItemsListMode,
  type FeedItem,
} from "../../lib/feedPrefetch";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { displayItemEmoji } from "../../lib/submitEmojis";
import { ItemBountyPill } from "../commentProtocol/BountyBadge";

const PanoramaFilmReelAd = lazy(() => import("../PanoramaFilmReelAd"));
const PANORAMA_FILM_REEL_EVERY_N_ROWS = 20;
const INITIAL_VISIBLE_COUNT = 20;
const FEED_POLL_INTERVAL_MS = 20_000;
const FEED_FOCUS_REFRESH_DEBOUNCE_MS = 3_000;

export type { CategoryItemsListMode };

type Props = { categoryKey: string; mode: CategoryItemsListMode; pathPrefix?: string };

/**
 * Reserves exact film-strip height (zero CLS) and only mounts the lazy ad chunk,
 * portal, images, and scroll observers once the user scrolls near the slot.
 */
const DeferredAdSlot: React.FC<{ categoryKey: string; slotIndex: number }> = ({ categoryKey, slotIndex }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (visible) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "350px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) {
    return <div ref={hostRef} className="panorama-film-sizer" aria-hidden />;
  }

  return (
    <Suspense fallback={<div className="panorama-film-sizer" aria-hidden />}>
      <PanoramaFilmReelAd categoryKey={categoryKey} slotIndex={slotIndex} />
    </Suspense>
  );
};

const CategoryItemsFeed: React.FC<Props> = ({ categoryKey, mode, pathPrefix: pathPrefixProp }) => {
  const feedKey = categoryKey;
  const isGatedCategory = feedKey === "a-rich-mans-news";
  const itemPathPrefix = pathPrefixProp ?? pathPrefixForCategoryKey(feedKey);
  const [currentPage, setCurrentPage] = useState(0);
  const [loadedPage, setLoadedPage] = useState(0);

  const [items, setItems] = useState<FeedItem[]>(() => {
    if (isGatedCategory) return [];
    const hit = readCachedFeed(mode, feedKey, 0);
    return hit ? hit.items : [];
  });
  const [loading, setLoading] = useState<boolean>(() => items.length === 0);
  const [pageError, setPageError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);

  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { upvotedSubmissionIds } = useViewerSession();
  const getAccessTokenRef = useRef(getAccessToken);
  useEffect(() => {
    getAccessTokenRef.current = getAccessToken;
  }, [getAccessToken]);
  const gatedAuthReady = isGatedCategory && authenticated;
  const mutatingCountRef = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const itemsLengthRef = useRef(items.length);
  itemsLengthRef.current = items.length;

  // Paint the first 20 headlines immediately (fills above-the-fold), then expand the rest on next frame.
  useEffect(() => {
    if (items.length <= visibleCount) return;
    const raf = requestAnimationFrame(() => {
      startTransition(() => setVisibleCount(items.length));
    });
    return () => cancelAnimationFrame(raf);
  }, [items.length, visibleCount]);

  useEffect(() => {
    const controller = new AbortController();
    let requestSeq = 0;
    const cached = isGatedCategory ? undefined : readCachedFeed(mode, feedKey, currentPage);
    const hasFreshCache = Boolean(cached && Date.now() - cached.at < CLIENT_FEED_FRESH_MS);

    setPageError(null);
    if (cached) {
      startTransition(() => {
        setItems(cached.items);
        setLoadedPage(currentPage);
      });
      setLoading(false);
    } else {
      setLoading(true);
    }

    const loadLatest = async (silent: boolean, forceFresh = false) => {
      if (mutatingCountRef.current > 0) return;
      const seq = ++requestSeq;
      lastRefreshAtRef.current = Date.now();
      try {
        const token = gatedAuthReady ? await getAccessTokenRef.current() : null;
        const data = await fetchFeedPage(
          currentPage,
          feedKey,
          mode,
          controller.signal,
          token,
          forceFresh,
        );
        if (controller.signal.aborted || mutatingCountRef.current > 0 || seq !== requestSeq) return;
        setPageError(null);
        startTransition(() => {
          setItems(data);
          setLoadedPage(currentPage);
        });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || seq !== requestSeq) return;
        if (!silent || itemsLengthRef.current === 0) {
          setPageError("Could not load stories right now. Please try again.");
        }
      } finally {
        if (!silent && !controller.signal.aborted && seq === requestSeq) setLoading(false);
      }
    };

    if (!hasFreshCache || retryTick > 0) {
      void loadLatest(false);
    }

    // Live SSE subscription on page 0 of public boards so new/deleted stories appear in real time (<300ms).
    let eventSource: EventSource | null = null;
    let sseConnected = false;
    let hadStreamDisconnect = false;
    let feedDebounceTimer: number | undefined;
    const canStream =
      currentPage === 0 &&
      !isGatedCategory &&
      typeof EventSource !== "undefined" &&
      import.meta.env.MODE !== "test";

    const clearFeedDebounce = () => {
      if (feedDebounceTimer !== undefined) {
        window.clearTimeout(feedDebounceTimer);
        feedDebounceTimer = undefined;
      }
    };

    const closeStream = () => {
      sseConnected = false;
      clearFeedDebounce();
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const openStream = () => {
      if (!canStream || controller.signal.aborted || eventSource) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      try {
        const es = new EventSource(
          `${getApiBase()}/items/stream?cat=${encodeURIComponent(feedKey)}`,
        );
        es.onopen = () => {
          const wasReconnect = hadStreamDisconnect;
          sseConnected = true;
          hadStreamDisconnect = false;
          if (wasReconnect && !controller.signal.aborted) {
            markFeedMutated();
            void loadLatest(true, true);
          }
        };
        es.addEventListener("feed", () => {
          if (controller.signal.aborted) return;
          markFeedMutated();
          clearFeedDebounce();
          feedDebounceTimer = window.setTimeout(() => {
            feedDebounceTimer = undefined;
            if (!controller.signal.aborted) {
              void loadLatest(true, true);
            }
          }, 500);
        });
        es.onerror = () => {
          sseConnected = false;
          hadStreamDisconnect = true;
          if (es.readyState === EventSource.CLOSED) {
            try {
              es.close();
            } catch {
              /* ignore */
            }
            if (eventSource === es) {
              eventSource = null;
            }
          }
        };
        eventSource = es;
      } catch {
        sseConnected = false;
      }
    };

    openStream();

    const onVisibilityOrFocus = () => {
      if (controller.signal.aborted) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        closeStream();
        return;
      }
      openStream();
      if (Date.now() - lastRefreshAtRef.current < FEED_FOCUS_REFRESH_DEBOUNCE_MS) return;
      void loadLatest(true);
    };

    const maybePoll = () => {
      if (controller.signal.aborted) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (!eventSource && canStream) {
        openStream();
      }
      // When SSE is actively connected, skip redundant 20s polls unless 60s have elapsed as a safety net.
      const minGap = sseConnected ? 60_000 : FEED_POLL_INTERVAL_MS - 500;
      if (Date.now() - lastRefreshAtRef.current < minGap) return;
      void loadLatest(true);
    };

    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    const pollInterval =
      currentPage === 0 && !isGatedCategory
        ? window.setInterval(maybePoll, FEED_POLL_INTERVAL_MS)
        : undefined;

    return () => {
      controller.abort();
      closeStream();
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      if (pollInterval !== undefined) window.clearInterval(pollInterval);
    };
  }, [feedKey, isGatedCategory, mode, currentPage, gatedAuthReady, retryTick]);

  const handlePageChange = useCallback((nextPage: number) => {
    setCurrentPage(Math.max(0, nextPage));
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const handleOptimisticPoints = useCallback((id: string, delta: number) => {
    setItems((prev) =>
      prev.map((it) => {
        const rowId = String(it._id ?? it.id ?? "");
        if (rowId !== id) return it;
        return { ...it, points: Math.max(0, (it.points ?? 0) + delta) };
      }),
    );
  }, []);

  const handleServerItem = useCallback((id: string, updated: FeedItem) => {
    setItems((prev) =>
      prev.map((it) => {
        const rowId = String(it._id ?? it.id ?? "");
        if (rowId !== id) return it;
        return {
          ...it,
          ...(typeof updated.points === "number" ? { points: updated.points } : {}),
          ...(updated.protocolCommentId !== undefined
            ? { protocolCommentId: updated.protocolCommentId }
            : {}),
          ...(updated.protocolCommentCid !== undefined
            ? { protocolCommentCid: updated.protocolCommentCid }
            : {}),
        };
      }),
    );
  }, []);

  const handleMutatingChange = useCallback((delta: 1 | -1) => {
    mutatingCountRef.current = Math.max(0, mutatingCountRef.current + delta);
  }, []);

  const { voteItem: handleVote } = useItemVote<FeedItem>({
    pathPrefix: itemPathPrefix,
    onOptimisticPoints: handleOptimisticPoints,
    onServerItem: handleServerItem,
    onMutatingChange: handleMutatingChange,
  });

  const handleDelete = async (id: string) => {
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    mutatingCountRef.current += 1;
    const prevSnapshot = items;
    const deletedRow = items.find((it) => String(it._id ?? it.id ?? "") === id);
    setItems((prev) => prev.filter((it) => String(it._id ?? it.id ?? "") !== id));
    invalidateAllCachedFeeds();
    try {
      const response = await apiFetch(`/items/${encodeURIComponent(id)}`, {
        method: "DELETE",
        token,
      });
      if (!response.ok) throw new Error("Delete failed");
      void import("../../lib/commentProtocol/adapter")
        .then(({ deleteHeadlineComment }) =>
          deleteHeadlineComment({
            itemId: id,
            pathPrefix: deletedRow?.category
              ? pathPrefixForCategoryKey(deletedRow.category)
              : itemPathPrefix,
            categoryKey: deletedRow?.category ?? feedKey,
            protocolCommentId: deletedRow?.protocolCommentId ?? null,
            protocolCommentCid: deletedRow?.protocolCommentCid ?? null,
            expectedAuthorUsername: deletedRow?.author ?? null,
            ownerId: user?.id ?? null,
            accessToken: token,
            getAccessToken,
          }),
        )
        .catch(() => {
          /* non-blocking protocol cleanup */
        });
    } catch (error) {
      console.error("Delete error:", error);
      setItems(prevSnapshot);
    } finally {
      mutatingCountRef.current = Math.max(0, mutatingCountRef.current - 1);
    }
  };

  const rankOffset = loadedPage * FEED_PAGE_SIZE;
  const boardTitle = titleForCategory(feedKey);

  return (
    <div>
      {mode === "ask" || mode === "show" ? (
        <div style={{ marginLeft: "8px", marginTop: "4px", marginBottom: "10px", fontSize: "12px" }}>
          <Link
            to={`${itemPathPrefix}/submit?type=${mode}`}
            style={{ textDecoration: "underline" }}
          >
            {mode === "ask" ? "post ask" : "post show"}
          </Link>
        </div>
      ) : null}
      {loading && items.length === 0 ? (
        <div style={{ padding: "12px 16px", fontSize: "12px", color: "#666" }}>Loading stories...</div>
      ) : null}
      {!loading && !pageError && items.length === 0 ? (
        <div style={{ padding: "10px 16px", fontSize: "12px", color: "#666" }}>
          {currentPage > 0
            ? "No more stories."
            : mode === "ask"
              ? `No Ask ${boardTitle} posts yet.`
              : mode === "show"
                ? `No Show ${boardTitle} posts yet.`
                : `No stories yet in ${boardTitle}.`}
        </div>
      ) : null}
      {pageError ? (
        <div
          role="alert"
          style={{
            padding: "8px 14px",
            margin: "6px 0",
            fontSize: "11.5px",
            color: "#b00020",
            backgroundColor: "#fdeeee",
            border: "1px solid #f2bcbc",
            borderRadius: "4px",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <span>{pageError}</span>
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
            style={{ fontSize: "11px", padding: "2px 8px", cursor: "pointer" }}
          >
            Retry
          </button>
        </div>
      ) : null}
      <table id="container" style={{ width: "100%", opacity: loading && items.length > 0 ? 0.65 : 1 }}>
        <tbody>
          {items.slice(0, visibleCount).map((item, index) => {
            const rowId = String(item._id ?? item.id ?? index);
            const safeUrl = safeExternalHref(item.url);
            const domain = safeUrl ? stripToDomain(safeUrl) : "";
            const isUpvoted = upvotedSubmissionIds.has(rowId);
            return (
              <React.Fragment key={rowId}>
                <tr className="athing">
                  <td className="title">
                    <span
                      style={{
                        color: "black",
                        display: "flex",
                        gap: "5px",
                        marginTop: "5px",
                      }}
                      className="titleline"
                    >
                      <span style={{ color: "black", minWidth: "23px" }} className="rank">
                        {index + 1 + rankOffset}.
                      </span>
                      <span style={{ fontSize: "11px", color: "black" }}>
                        <button
                          type="button"
                          aria-label={isUpvoted ? "Upvoted" : "Upvote"}
                          disabled={isUpvoted}
                          onClick={() =>
                            void handleVote(rowId, true, {
                              protocolCommentId: item.protocolCommentId,
                              protocolCommentCid: item.protocolCommentCid,
                            })
                          }
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            margin: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            cursor: isUpvoted ? "default" : "pointer",
                            visibility: isUpvoted ? "hidden" : "visible",
                          }}
                        >
                          <img
                            style={{
                              marginRight: "8px",
                            }}
                            src="/tpp.png"
                            height="18"
                            width="18"
                            alt=""
                            aria-hidden="true"
                            className="cnUpVote"
                            id={rowId}
                            loading="lazy"
                            decoding="async"
                          />
                        </button>
                      </span>
                      <span
                        className="tn-title-main"
                        style={{
                          display: "inline-flex",
                          alignItems: "baseline",
                          gap: 6,
                          minWidth: 0,
                          flex: "1 1 auto",
                        }}
                      >
                        {safeUrl ? (
                          <a
                            style={{ color: "black", minWidth: 0 }}
                            href={safeUrl}
                            rel="noopener noreferrer nofollow ugc"
                          >
                            {item.title}
                          </a>
                        ) : (
                          <Link
                            style={{ color: "black", minWidth: 0 }}
                            to={itemThreadHref(itemPathPrefix, rowId)}
                            onPointerEnter={() => prefetchStoryRoute(itemPathPrefix, feedKey, item)}
                            onFocus={() => prefetchStoryRoute(itemPathPrefix, feedKey, item)}
                            onClick={() => {
                              seedCachedItem(item, false);
                              primeItemThreadNavigation(itemPathPrefix, feedKey, rowId);
                            }}
                          >
                            {item.title}
                          </Link>
                        )}
                        {mode === "main" ? (
                          <>
                            {" "}
                            <span
                              style={{ fontSize: 14, lineHeight: "18px", flexShrink: 0 }}
                              aria-hidden
                              title="Headline emoji"
                            >
                              {displayItemEmoji(item.emoji)}
                            </span>
                          </>
                        ) : null}
                        <ItemBountyPill
                          amount={item.bountyAmount}
                          mint={item.bountyMint}
                          awardedTx={item.bountyAwardedTx}
                        />
                      </span>
                      <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <span
                      className="subline"
                      style={{
                        marginLeft: "59px",
                        fontSize: "10px",
                      }}
                    >
                      <span className="score">
                        {item.points ?? 0} {(item.points ?? 0) === 1 ? "point" : "points"}
                      </span>{" "}
                      | by{" "}
                      {item.author ? (
                        <Link
                          className="cnUser"
                          style={{ cursor: "pointer" }}
                          to={`/user/${encodeURIComponent(String(item.author))}`}
                          onClick={() => {
                            localStorage.setItem("SelectedUser", String(item.author));
                          }}
                        >
                          {item.author}
                        </Link>
                      ) : (
                        <span className="cnUser">anon</span>
                      )}{" "}
                      <span className="age" title={item.createdAt}>
                        | {timeSince(item.createdAt)}
                      </span>{" "}
                      <Link
                        className="cnComment"
                        style={{ cursor: "pointer" }}
                        to={itemThreadHref(itemPathPrefix, rowId)}
                        id={`${rowId}*`}
                        onPointerEnter={() => prefetchStoryRoute(itemPathPrefix, feedKey, item)}
                        onFocus={() => prefetchStoryRoute(itemPathPrefix, feedKey, item)}
                        onClick={() => {
                          seedCachedItem(item, false);
                          primeItemThreadNavigation(itemPathPrefix, feedKey, rowId);
                        }}
                      >
                        | {(() => {
                          const c = threadCommentCount(item);
                          return c === 1 ? "1\u00A0comment" : `${c}\u00A0comments`;
                        })()}
                      </Link>{" "}
                      <SublineModerationLink
                        author={item.author}
                        onClick={() => void handleDelete(rowId)}
                      />{" "}
                      <button
                        type="button"
                        id={`${rowId}$`}
                        className="cnDownVote"
                        disabled={!isUpvoted}
                        onClick={() =>
                          void handleVote(rowId, false, {
                            protocolCommentId: item.protocolCommentId,
                            protocolCommentCid: item.protocolCommentCid,
                          })
                        }
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          margin: 0,
                          font: "inherit",
                          color: "#828282",
                          cursor: isUpvoted ? "pointer" : "default",
                          visibility: isUpvoted ? "visible" : "hidden",
                          pointerEvents: isUpvoted ? "auto" : "none",
                        }}
                      >
                        | unvote
                      </button>
                    </span>
                  </td>
                </tr>
                {(index + 1) % PANORAMA_FILM_REEL_EVERY_N_ROWS === 0 ? (
                  <tr style={{ width: "100%" }}>
                    <td
                      style={{
                        width: "100%",
                        padding: 0,
                        overflow: "visible",
                      }}
                    >
                      <DeferredAdSlot
                        categoryKey={feedKey}
                        slotIndex={Math.floor((index + 1) / PANORAMA_FILM_REEL_EVERY_N_ROWS)}
                      />
                    </td>
                  </tr>
                ) : null}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: "8px",
          marginTop: "20px",
          marginLeft: "30px",
        }}
      >
        {currentPage > 0 ? (
          <button
            type="button"
            disabled={loading}
            style={{
              background: "none",
              border: "none",
              padding: "2px 6px",
              font: "inherit",
              color: "#828282",
              marginLeft: "10px",
              cursor: loading ? "wait" : "pointer",
            }}
            onClick={() => handlePageChange(Math.max(0, currentPage - 1))}
          >
            Back
          </button>
        ) : null}
        {items.length >= FEED_PAGE_SIZE ? (
          <button
            type="button"
            disabled={loading}
            style={{
              background: "none",
              border: "none",
              padding: "2px 6px",
              font: "inherit",
              color: "#828282",
              marginLeft: "10px",
              cursor: loading ? "wait" : "pointer",
            }}
            onClick={() => handlePageChange(currentPage + 1)}
          >
            Next
          </button>
        ) : null}
        {loading && items.length > 0 ? (
          <span style={{ fontSize: "11px", color: "#666" }}>Loading page...</span>
        ) : null}
      </div>
    </div>
  );
};

export default CategoryItemsFeed;
