import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { SublineModerationLink } from "../ModerationAnchors";
import { usePopup } from "../../assets/providers/popupContext";
import { useItemVote } from "../../hooks/useItemVote";
import { apiFetch, isAbortError } from "../../lib/apiClient";
import {
  fetchPublicItemDetail,
  invalidateAllCachedFeeds,
  invalidateCachedItem,
  isItemCacheFresh,
  readCachedItem,
  seedCachedItem,
} from "../../lib/feedPrefetch";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { ItemBountyPill } from "../commentProtocol/BountyBadge";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";

interface Item {
  _id: string;
  id?: string;
  author: string;
  title: string;
  url?: string;
  category?: string;
  comments: string[] | number;
  commentCount?: number;
  createdAt: string;
  points: number;
  replies?: string[];
  item?: string;
  text?: string;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyWinnerCommentId?: string | null;
  bountyAwardedTx?: string | null;
  protocolCommentId?: string | null;
  protocolCommentCid?: string | null;
}

const CryptoSelectedItem: React.FC<{
  pathPrefix?: string;
  categoryKey?: string;
  itemId?: string;
  liveCommentCount?: number | null;
  onItemResolved?: (item: { title?: string } | null) => void;
}> = ({
  pathPrefix: pathPrefixProp,
  categoryKey: categoryKeyProp,
  itemId: itemIdProp,
  liveCommentCount = null,
  onItemResolved,
}) => {
  const { id: routeId } = useParams<{ id: string }>();
  const id = itemIdProp ?? routeId;
  const location = useLocation();
  const navigate = useNavigate();

  const isGatedRoute =
    location.pathname.toLowerCase().startsWith("/a-rich-mans-news/") ||
    categoryKeyProp?.toLowerCase() === "a-rich-mans-news";
  const initialCached = !isGatedRoute && id ? readCachedItem(id) : undefined;
  const [item, setItem] = useState<Item | null>(() =>
    initialCached ? (initialCached.item as Item) : null,
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCached);
  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();
  const { setItemComments, setItemCommentsMeta, activeItemBounty, setActiveItemBounty } = usePopup();
  const gatedAuthReady = isGatedRoute && authenticated;
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const authenticatedRef = useRef(authenticated);
  authenticatedRef.current = authenticated;
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const onItemResolvedRef = useRef(onItemResolved);
  onItemResolvedRef.current = onItemResolved;

  // M-3: Never tear down an already-loaded public story or double-fetch comments when
  // deferred Privy hydration flips `authenticated` or `getAccessToken` identity.
  useEffect(() => {
    setItemComments(undefined);
    setActiveItemBounty(null);
    if (!id) {
      setItem(null);
      setItemCommentsMeta(null);
      setLoading(false);
      onItemResolvedRef.current?.(null);
      return;
    }

    const cachedEntry = !isGatedRoute ? readCachedItem(id) : undefined;
    if (cachedEntry) {
      const cachedItem = cachedEntry.item as Item;
      setItem(cachedItem);
      setLoading(false);
      onItemResolvedRef.current?.(cachedItem);
      if (
        typeof cachedItem.bountyAmount === "number" &&
        cachedItem.bountyAmount > 0 &&
        (cachedItem.bountyMint === "SOL" || cachedItem.bountyMint === "USDC")
      ) {
        setActiveItemBounty({
          itemId: String(cachedItem._id ?? cachedItem.id ?? id),
          itemAuthor: cachedItem.author,
          bountyAmount: cachedItem.bountyAmount,
          bountyMint: cachedItem.bountyMint,
          bountyWinnerCommentId: cachedItem.bountyWinnerCommentId ?? null,
          bountyAwardedTx: cachedItem.bountyAwardedTx ?? null,
        });
      }
      if (isItemCacheFresh(cachedEntry)) {
        setItemComments(Array.isArray(cachedItem.comments) ? cachedItem.comments : undefined);
        setItemCommentsMeta({ itemId: id, status: "ready" });
        return () => {
          setItemComments(undefined);
          setItemCommentsMeta(null);
          setActiveItemBounty(null);
        };
      }
    } else {
      setItem(null);
      setLoading(true);
    }

    setItemCommentsMeta({ itemId: id, status: "loading" });
    const controller = new AbortController();
    void (async () => {
      try {
        let data: Item | null = null;
        if (!isGatedRoute) {
          // Coalesce with hover prefetch for instant public story resolution.
          data = (await fetchPublicItemDetail(id, controller.signal)) as Item | null;
        }
        if (!data && !controller.signal.aborted) {
          const token =
            isGatedRoute && authenticatedRef.current
              ? await getAccessTokenRef.current().catch(() => null)
              : null;
          const response = await apiFetch(`/items/${encodeURIComponent(id)}`, {
            method: "GET",
            token,
            cache: "default",
            signal: controller.signal,
          });
          if (response.status === 401 || response.status === 403) {
            if (!pathnameRef.current.toLowerCase().startsWith("/a-rich-mans-news/")) {
              navigate(`/a-rich-mans-news/item/${encodeURIComponent(id)}`, { replace: true });
              return;
            }
            throw new Error(`Error: ${response.status}`);
          }
          if (!response.ok) throw new Error(`Error: ${response.status}`);
          data = (await response.json()) as Item | null;
        }
        if (controller.signal.aborted) return;
        if (
          data?.category === "a-rich-mans-news" &&
          !pathnameRef.current.toLowerCase().startsWith("/a-rich-mans-news/")
        ) {
          navigate(`/a-rich-mans-news/item/${encodeURIComponent(id)}`, { replace: true });
          return;
        }
        if (data && data.category !== "a-rich-mans-news") {
          seedCachedItem(data, true);
        }
        setItem(data);
        onItemResolvedRef.current?.(data ?? null);
        setItemComments(Array.isArray(data?.comments) ? data.comments : undefined);
        setItemCommentsMeta({ itemId: id, status: "ready" });
        if (
          data &&
          typeof data.bountyAmount === "number" &&
          data.bountyAmount > 0 &&
          (data.bountyMint === "SOL" || data.bountyMint === "USDC")
        ) {
          setActiveItemBounty({
            itemId: String(data._id ?? data.id ?? id),
            itemAuthor: data.author,
            bountyAmount: data.bountyAmount,
            bountyMint: data.bountyMint,
            bountyWinnerCommentId: data.bountyWinnerCommentId ?? null,
            bountyAwardedTx: data.bountyAwardedTx ?? null,
          });
        } else {
          setActiveItemBounty(null);
        }
      } catch (error) {
        if (isAbortError(error)) return;
        console.error("Fetch error:", error);
        if (!controller.signal.aborted) {
          if (!cachedEntry) {
            setItem(null);
            onItemResolvedRef.current?.(null);
          }
          setItemComments(undefined);
          setItemCommentsMeta({ itemId: id, status: "ready" });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      setItemComments(undefined);
      setItemCommentsMeta(null);
      setActiveItemBounty(null);
    };
  }, [id, isGatedRoute, gatedAuthReady, navigate, setItemComments, setItemCommentsMeta, setActiveItemBounty]);

  const handleOptimisticPoints = useCallback((_itemId: string, delta: number) => {
    setItem((prev) =>
      prev ? { ...prev, points: Math.max(0, (prev.points ?? 0) + delta) } : prev,
    );
  }, []);

  const handleServerItem = useCallback((_itemId: string, updated: Item) => {
    setItem((prev) =>
      prev
        ? {
            ...prev,
            ...(typeof updated.points === "number" ? { points: updated.points } : {}),
            ...(updated.protocolCommentId !== undefined
              ? { protocolCommentId: updated.protocolCommentId }
              : {}),
            ...(updated.protocolCommentCid !== undefined
              ? { protocolCommentCid: updated.protocolCommentCid }
              : {}),
          }
        : updated,
    );
  }, []);

  const { voteItem: handleVote } = useItemVote<Item>({
    pathPrefix: pathPrefixProp,
    onOptimisticPoints: handleOptimisticPoints,
    onServerItem: handleServerItem,
  });

  const handleDelete = async (targetItemId: string) => {
    if (!targetItemId) return;
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await apiFetch(`/items/${encodeURIComponent(targetItemId)}`, {
        method: "DELETE",
        token,
      });
      if (response.ok) {
        const deletedItem = item;
        const resolvedDeletePrefix =
          (deletedItem?.category ? pathPrefixForCategoryKey(deletedItem.category) : "") ||
          pathPrefix;
        void import("../../lib/commentProtocol/adapter")
          .then(({ deleteHeadlineComment }) =>
            deleteHeadlineComment({
              itemId: targetItemId,
              pathPrefix: resolvedDeletePrefix,
              categoryKey: deletedItem?.category ?? feedKey,
              protocolCommentId: deletedItem?.protocolCommentId ?? null,
              protocolCommentCid: deletedItem?.protocolCommentCid ?? null,
              expectedAuthorUsername: deletedItem?.author ?? null,
              ownerId: user?.id ?? null,
              accessToken: token,
              getAccessToken,
            }),
          )
          .catch(() => {
            /* non-blocking protocol cleanup */
          });
        invalidateCachedItem(targetItemId);
        invalidateAllCachedFeeds();
        setItem(null);
        onItemResolvedRef.current?.(null);
      }
    } catch (error) {
      console.error("Delete error:", error);
    }
  };

  const pathPrefix =
    pathPrefixProp ??
    (typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnItemPathPrefix") ?? "/crypto")
      : "/crypto");
  const feedKey =
    categoryKeyProp ??
    (typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnCommentCategory") ?? "Crypto")
      : "Crypto");

  const rowId = String(item?._id ?? item?.id ?? id ?? "");
  const isUpvoted = Boolean(rowId) && upvotedSubmissionIds.has(rowId);
  const safeUrl = safeExternalHref(item?.url);
  const domain = safeUrl ? stripToDomain(safeUrl) : "";
  const apiCommentCount = threadCommentCount(item ?? ({} as Item));
  const commentDisplayCount =
    typeof liveCommentCount === "number" && Number.isFinite(liveCommentCount) && liveCommentCount >= 0
      ? Math.max(liveCommentCount, apiCommentCount)
      : apiCommentCount;
  const commentLabel = commentDisplayCount === 1 ? "1 comment" : `${commentDisplayCount} comments`;
  const effectiveBountyAmount =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyAmount
      : item?.bountyAmount ?? null;
  const effectiveBountyMint =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyMint
      : item?.bountyMint ?? null;
  const effectiveAwardedTx =
    activeItemBounty && activeItemBounty.itemId === rowId
      ? activeItemBounty.bountyAwardedTx ?? null
      : item?.bountyAwardedTx ?? null;
  const isItemOwner = Boolean(username && item?.author && username === item.author);

  if (loading && !item) {
    return (
      <div style={{ padding: "8px 16px", fontSize: "12px", color: "#666" }}>
        Loading story...
      </div>
    );
  }

  if (!item) {
    return (
      <div
        role="status"
        style={{
          padding: "12px 16px",
          fontSize: "12px",
          color: "#444",
          lineHeight: 1.6,
        }}
      >
        <h1 style={{ fontSize: "14px", fontWeight: 700, color: "#111", margin: "0 0 6px" }}>
          Story not found
        </h1>
        <p style={{ margin: "0 0 8px", color: "#666" }}>
          This story may have been deleted or does not exist.
        </p>
        <Link to={pathPrefix} style={{ color: "#053eff", textDecoration: "underline" }}>
          ← Back to board
        </Link>
      </div>
    );
  }

  return (
    <div>
      <table id="container">
        <tbody style={{ display: "grid" }}>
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
                    1.
                  </span>
                  <span style={{ fontSize: "11px", color: "black" }}>
                    <button
                      type="button"
                      aria-label={isUpvoted ? "Upvoted" : "Upvote"}
                      disabled={isUpvoted}
                      onClick={() =>
                        void handleVote(rowId, true, {
                          protocolCommentId: item?.protocolCommentId,
                          protocolCommentCid: item?.protocolCommentCid,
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
                        decoding="async"
                        alt=""
                        aria-hidden="true"
                        className="cnUpVote"
                        id={rowId}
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
                    <h1 style={{ fontSize: "inherit", fontWeight: "inherit", margin: 0, display: "inline", minWidth: 0 }}>
                      {safeUrl ? (
                        <a
                          style={{ color: "black", minWidth: 0 }}
                          href={safeUrl}
                          rel="noopener noreferrer nofollow ugc"
                        >
                          {item?.title}
                        </a>
                      ) : (
                        <span style={{ color: "black", minWidth: 0 }}>{item?.title}</span>
                      )}
                    </h1>
                    <ItemBountyPill
                      amount={effectiveBountyAmount}
                      mint={effectiveBountyMint}
                      awardedTx={effectiveAwardedTx}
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
                    {item?.points ?? 0} {(item?.points ?? 0) === 1 ? "point" : "points"}
                  </span>{" "}
                  | by{" "}
                  {item?.author ? (
                    <Link
                      className="cnUser"
                      style={{ cursor: "pointer" }}
                      to={`/user/${encodeURIComponent(item.author)}`}
                      onClick={() => {
                        localStorage.setItem("SelectedUser", item.author);
                      }}
                    >
                      {item.author}
                    </Link>
                  ) : (
                    <span>anon</span>
                  )}{" "}
                  <span className="age" title={item?.createdAt}>
                    | {timeSince(item?.createdAt)}
                  </span>{" "}
                  <Link
                    className="cnComment"
                    style={{ cursor: "pointer" }}
                    to={itemThreadHref(pathPrefix, rowId)}
                    id={`${rowId}*`}
                    onClick={() => primeItemThreadNavigation(pathPrefix, feedKey, rowId)}
                  >
                    | {commentLabel}
                  </Link>{" "}
                  <SublineModerationLink
                    author={item?.author}
                    onClick={() => void handleDelete(rowId)}
                  />{" "}
                  <button
                    type="button"
                    id={`${rowId}$`}
                    className="cnDownVote"
                    disabled={!isUpvoted}
                    onClick={() =>
                      void handleVote(rowId, false, {
                        protocolCommentId: item?.protocolCommentId,
                        protocolCommentCid: item?.protocolCommentCid,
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
            {item?.text ? (
              <tr>
                <td style={{ paddingTop: "12px", paddingLeft: "59px" }}>
                  <span>{item.text}</span>
                </td>
              </tr>
            ) : null}
            {effectiveBountyAmount && effectiveBountyAmount > 0 && effectiveBountyMint ? (
              <tr>
                <td style={{ paddingTop: "6px", paddingLeft: "59px", fontSize: "10px", color: "#828282" }}>
                  {effectiveAwardedTx ? (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      awarded
                      {/^[1-9A-HJ-NP-Za-km-z]{32,128}$/.test(effectiveAwardedTx) ? (
                        <>
                          {" ("}
                          <a
                            href={`https://solscan.io/tx/${encodeURIComponent(effectiveAwardedTx)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: "#828282", textDecoration: "underline" }}
                          >
                            tx
                          </a>
                          )
                        </>
                      ) : null}
                    </>
                  ) : isItemOwner ? (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      open — click &ldquo;award&rdquo; on a comment below to pay in USDC
                    </>
                  ) : (
                    <>
                      bounty:{" "}
                      {effectiveBountyMint === "USDC"
                        ? `$${effectiveBountyAmount} USDC`
                        : `${effectiveBountyAmount} ${effectiveBountyMint}`}{" "}
                      open
                    </>
                  )}
                </td>
              </tr>
            ) : null}
          </React.Fragment>
        </tbody>
      </table>
    </div>
  );
};

export default CryptoSelectedItem;
