import React, { lazy, Suspense, useEffect, useState, startTransition } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { SublineModerationLink } from "../ModerationAnchors";
import { getApiBase } from "../../lib/apiBase";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { displayItemEmoji } from "../../lib/submitEmojis";
import { ItemBountyPill } from "../commentProtocol/BountyBadge";

const PanoramaFilmReelAd = lazy(() => import("../PanoramaFilmReelAd"));
const PanoramaCreatorVideo = lazy(() => import("../PanoramaCreatorVideo"));
/** Keep in sync with `PanoramaFilmReelAd` export. */
const PANORAMA_FILM_REEL_EVERY_N_ROWS = 20;

const PANORAMA_CREATOR_VIDEO_ID = String(import.meta.env.VITE_PANORAMA_CREATOR_VIDEO_ID || "").trim();

export type CategoryItemsListMode = "main" | "newest" | "ask" | "show";

const LEGACY_PUT_ENDPOINTS: Record<CategoryItemsListMode, string> = {
  main: "items/main/pages/cat",
  newest: "items/newest/pages/cat",
  ask: "items/ask/pages/cat",
  show: "items/show/pages/cat",
};

type Props = { categoryKey: string; mode: CategoryItemsListMode; pathPrefix?: string };

type FeedItem = {
  _id?: string;
  id?: string;
  url?: string;
  title?: string;
  author?: string;
  points?: number;
  createdAt?: string;
  emoji?: string;
  comments?: unknown;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyAwardedTx?: string | null;
};

/** Short-lived in-memory client cache so back/forward SPA navigation is instant. */
const feedCache = new Map<string, { items: FeedItem[]; at: number }>();
const CLIENT_FEED_TTL_MS = 25_000;
const FEED_PAGE_SIZE = 100;

async function fetchFeedPage(
  pageNum: number,
  categoryKey: string,
  mode: CategoryItemsListMode,
  signal?: AbortSignal,
  accessToken?: string | null,
): Promise<FeedItem[]> {
  const base = getApiBase();
  const params = new URLSearchParams({
    mode,
    cat: categoryKey,
    page: String(Math.max(0, pageNum || 0)),
    limit: String(FEED_PAGE_SIZE),
  });
  const authHeaders: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};

  // Prefer cacheable GET endpoint (enables Vercel Edge CDN & browser caching).
  try {
    const getRes = await fetch(`${base}/items/feed?${params.toString()}`, {
      method: "GET",
      headers: authHeaders,
      signal,
    });
    if (getRes.ok) {
      const data = (await getRes.json()) as FeedItem[];
      return Array.isArray(data) ? data : [];
    }
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") throw err;
  }

  // Graceful fallback for older API deployments without GET /items/feed.
  try {
    const useTop100 = mode === "main" && (!pageNum || pageNum === 0);
    const response = await fetch(
      `${base}/${useTop100 ? "items/main/top/cat" : LEGACY_PUT_ENDPOINTS[mode]}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(
          useTop100
            ? { cat: categoryKey, limit: FEED_PAGE_SIZE }
            : { pageNumber: pageNum || 0, cat: categoryKey },
        ),
        signal,
      },
    );
    if (!response.ok) throw new Error(`Error: ${response.status}`);
    const data = (await response.json()) as FeedItem[];
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") throw error;
    console.error("Fetch error:", error);
    return [];
  }
}

const CategoryItemsFeed: React.FC<Props> = ({ categoryKey, mode, pathPrefix: pathPrefixProp }) => {
  const feedKey = resolveCategoryFeedKey(categoryKey);
  const isGatedCategory = feedKey === "a-rich-mans-news";
  const itemPathPrefix = pathPrefixProp ?? pathPrefixForCategoryKey(feedKey);
  const [currentPage, setCurrentPage] = useState(0);

  const cacheKey = `${mode}:${feedKey}:${currentPage}`;
  const [items, setItems] = useState<FeedItem[]>(() => {
    if (isGatedCategory) return [];
    const hit = feedCache.get(cacheKey);
    return hit && Date.now() - hit.at < CLIENT_FEED_TTL_MS ? hit.items : [];
  });
  const [loading, setLoading] = useState<boolean>(() => items.length === 0);

  const { login, authenticated, getAccessToken } = usePrivy();
  const { upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();

  useEffect(() => {
    setCurrentPage(0);
  }, [feedKey, mode]);

  useEffect(() => {
    const controller = new AbortController();
    const key = `${mode}:${feedKey}:${currentPage}`;
    const cached = isGatedCategory ? undefined : feedCache.get(key);
    const hasFreshCache = cached && Date.now() - cached.at < CLIENT_FEED_TTL_MS;

    if (cached) {
      startTransition(() => setItems(cached.items));
      setLoading(false);
    } else {
      setLoading(true);
    }

    if (hasFreshCache) {
      return () => controller.abort();
    }

    void (async () => {
      try {
        const token = isGatedCategory && authenticated ? await getAccessToken() : null;
        const data = await fetchFeedPage(currentPage, feedKey, mode, controller.signal, token);
        if (controller.signal.aborted) return;
        if (!isGatedCategory) {
          feedCache.set(key, { items: data, at: Date.now() });
        }
        startTransition(() => setItems(data));
      } catch {
        /* aborted */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [feedKey, isGatedCategory, mode, currentPage, authenticated, getAccessToken]);

  const handleVote = async (id: string, isUpvote: boolean) => {
    if (!authenticated) {
      login();
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }

    // Optimistic update for instant feel
    const delta = isUpvote ? 1 : -1;
    markItemUpvotedLocal(id, isUpvote);
    setItems((prev) =>
      prev.map((it) => {
        const rowId = String(it._id ?? it.id ?? "");
        if (rowId !== id) return it;
        return { ...it, points: Math.max(0, (it.points ?? 0) + delta) };
      }),
    );

    const endpoint = isUpvote ? "upVote" : "downVote";
    try {
      const response = await fetch(`${getApiBase()}/items/${endpoint}/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error("Vote request failed");
      const updated = (await response.json()) as FeedItem | null;
      if (updated && typeof updated.points === "number") {
        setItems((prev) =>
          prev.map((it) => {
            const rowId = String(it._id ?? it.id ?? "");
            return rowId === id ? { ...it, points: updated.points } : it;
          }),
        );
      }
      feedCache.delete(`${mode}:${feedKey}:${currentPage}`);
    } catch (error) {
      // Revert on failure
      console.error("Vote error:", error);
      markItemUpvotedLocal(id, !isUpvote);
      setItems((prev) =>
        prev.map((it) => {
          const rowId = String(it._id ?? it.id ?? "");
          if (rowId !== id) return it;
          return { ...it, points: Math.max(0, (it.points ?? 0) - delta) };
        }),
      );
    }
  };

  const handleDelete = async (id: string) => {
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const prevSnapshot = items;
    setItems((prev) => prev.filter((it) => String(it._id ?? it.id ?? "") !== id));
    feedCache.delete(`${mode}:${feedKey}:${currentPage}`);
    try {
      const response = await fetch(`${getApiBase()}/items/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) throw new Error("Delete failed");
    } catch (error) {
      console.error("Delete error:", error);
      setItems(prevSnapshot);
    }
  };

  const rankOffset = currentPage * FEED_PAGE_SIZE;

  return (
    <div>
      {mode === "main" && PANORAMA_CREATOR_VIDEO_ID && feedKey.toLowerCase() === "crypto" ? (
        <Suspense fallback={null}>
          <PanoramaCreatorVideo videoId={PANORAMA_CREATOR_VIDEO_ID} />
        </Suspense>
      ) : null}
      {loading && items.length === 0 ? (
        <div style={{ padding: "12px 16px", fontSize: "12px", color: "#666" }}>Loading stories...</div>
      ) : null}
      <table id="container" style={{ width: "100%" }}>
        <tbody>
          {items.map((item, index) => {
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
                        <img
                          onClick={() => void handleVote(rowId, true)}
                          style={{
                            cursor: "pointer",
                            marginRight: "8px",
                            visibility: isUpvoted ? "hidden" : "visible",
                          }}
                          src="/tpp.png"
                          height="18"
                          width="18"
                          alt="Upvote"
                          className="cnUpVote"
                          id={rowId}
                          loading="lazy"
                          decoding="async"
                        />
                      </span>
                      <span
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
                            onClick={() => {
                              primeItemThreadNavigation(itemPathPrefix, feedKey, rowId);
                            }}
                          >
                            {item.title}
                          </Link>
                        )}
                        {mode === "main" ? (
                          <span
                            style={{ fontSize: 14, lineHeight: "18px", flexShrink: 0 }}
                            aria-hidden
                            title="Headline emoji"
                          >
                            {displayItemEmoji(item.emoji)}
                          </span>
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
                  <td colSpan={2}>
                    <span
                      className="subline"
                      style={{
                        marginLeft: "59px",
                        fontSize: "10px",
                      }}
                    >
                      <span className="score">{item.points} points</span> | by{" "}
                      <Link
                        className="cnUser"
                        style={{ cursor: "pointer" }}
                        to={`/user/${encodeURIComponent(String(item.author ?? ""))}`}
                        onClick={() => {
                          localStorage.setItem("SelectedUser", String(item.author ?? ""));
                        }}
                      >
                        {item.author}
                      </Link>{" "}
                      <span className="age" title={item.createdAt}>
                        | {timeSince(item.createdAt)}
                      </span>{" "}
                      <Link
                        className="cnComment"
                        style={{ cursor: "pointer" }}
                        to={itemThreadHref(itemPathPrefix, rowId)}
                        id={`${rowId}*`}
                        onClick={() => primeItemThreadNavigation(itemPathPrefix, feedKey, rowId)}
                      >
                        | {threadCommentCount(item)}&nbsp;comments
                      </Link>{" "}
                      <SublineModerationLink
                        author={item.author}
                        onClick={() => void handleDelete(rowId)}
                      />{" "}
                      <a
                        id={`${rowId}$`}
                        className="cnDownVote"
                        onClick={() => void handleVote(rowId, false)}
                        style={{
                          cursor: "pointer",
                          visibility: isUpvoted ? "visible" : "hidden",
                          pointerEvents: isUpvoted ? "auto" : "none",
                        }}
                      >
                        | unvote
                      </a>
                    </span>
                  </td>
                </tr>
                {(index + 1) % PANORAMA_FILM_REEL_EVERY_N_ROWS === 0 ? (
                  <tr style={{ width: "100%" }}>
                    <td
                      colSpan={2}
                      style={{
                        width: "100%",
                        padding: 0,
                        overflow: "visible",
                      }}
                    >
                      <Suspense fallback={null}>
                        <PanoramaFilmReelAd />
                      </Suspense>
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
          marginTop: "20px",
          marginLeft: "30px",
        }}
      >
        {currentPage > 0 ? (
          <div
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
          >
            Back
          </div>
        ) : null}
        {items.length >= FEED_PAGE_SIZE ? (
          <div
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setCurrentPage((p) => p + 1)}
          >
            Next
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default CategoryItemsFeed;
