import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { usePopup } from "../../assets/providers/popupContext";
import { useCommentVote } from "../../hooks/useCommentVote";
import RenderReplies from "./renderReplies";
import { CommentHeader } from "../commentProtocol/CommentHeader";
import { InlineReplyBox } from "../commentProtocol/InlineReplyBox";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import {
  fetchItemThreadComments,
  isPrivateHeadlineBoard,
  readCachedItemThread,
  type LegacyComment,
  type ThreadReadMeta,
} from "../../lib/commentProtocol/adapter";
import { saveCustomIndexerOrigin } from "../../lib/commentProtocol/constants";
import { ThreadTrustControls } from "../commentProtocol/ThreadTrustControls";
import { ForceIncludeWatchdogBar } from "../commentProtocol/ForceIncludeWatchdogBar";
import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";

const COMMENTS_PER_PAGE = 30;
const EMPTY_OPTIMISTIC: LegacyComment[] = [];

function countCommentTree(comment: LegacyComment): number {
  if (comment.replyNodes?.length) {
    return comment.replyNodes.reduce(
      (sum, child) => sum + 1 + countCommentTree(child),
      0,
    );
  }
  return comment.replies?.length ?? 0;
}

function collectAllCommentIds(
  nodes: LegacyComment[],
  out: Set<string> = new Set(),
): Set<string> {
  for (const node of nodes) {
    if (node._id) out.add(node._id);
    if (node.replyNodes?.length) {
      collectAllCommentIds(node.replyNodes, out);
    }
  }
  return out;
}

function hasCommentIdInTree(nodes: LegacyComment[], commentId: string): boolean {
  for (const node of nodes) {
    if (node._id === commentId) return true;
    if (node.replyNodes?.length && hasCommentIdInTree(node.replyNodes, commentId)) {
      return true;
    }
  }
  return false;
}

function adjustPointsInTree(
  nodes: LegacyComment[],
  commentId: string,
  delta: number,
): LegacyComment[] {
  let changed = false;
  const next = nodes.map((node) => {
    const nextReplies = node.replyNodes?.length
      ? adjustPointsInTree(node.replyNodes, commentId, delta)
      : node.replyNodes;
    if (node._id === commentId) {
      changed = true;
      return {
        ...node,
        points: node.points + delta,
        ...(nextReplies !== node.replyNodes ? { replyNodes: nextReplies } : {}),
      };
    }
    if (nextReplies !== node.replyNodes) {
      changed = true;
      return { ...node, replyNodes: nextReplies };
    }
    return node;
  });
  return changed ? next : nodes;
}

function applyPointDeltasToTree(
  nodes: LegacyComment[],
  deltas: Record<string, number>,
): LegacyComment[] {
  if (Object.keys(deltas).length === 0) return nodes;
  return nodes.map((node) => {
    const delta = deltas[node._id] ?? 0;
    const nextReplies = node.replyNodes?.length
      ? applyPointDeltasToTree(node.replyNodes, deltas)
      : node.replyNodes;
    if (delta === 0 && nextReplies === node.replyNodes) return node;
    return {
      ...node,
      points: node.points + delta,
      ...(nextReplies !== node.replyNodes ? { replyNodes: nextReplies } : {}),
    };
  });
}

function mergeOptimisticRepliesIntoTree(
  nodes: LegacyComment[],
  byParent: Record<string, LegacyComment[]>,
  existingTreeIds: Set<string>,
): LegacyComment[] {
  if (Object.keys(byParent).length === 0) return nodes;
  return nodes.map((node) => {
    const existingChildren = node.replyNodes ?? [];
    const mappedChildren =
      existingChildren.length > 0
        ? mergeOptimisticRepliesIntoTree(existingChildren, byParent, existingTreeIds)
        : existingChildren;
    const extras = byParent[node._id];
    if (!extras || extras.length === 0) {
      return mappedChildren !== existingChildren ? { ...node, replyNodes: mappedChildren } : node;
    }
    const existingChildIds = new Set(mappedChildren.map((c) => c._id));
    const pending = extras
      .filter((r) => r._id && !existingChildIds.has(r._id) && !existingTreeIds.has(r._id))
      .map((r) =>
        mergeOptimisticRepliesIntoTree([r], byParent, existingTreeIds)[0] ?? r,
      );
    if (pending.length === 0) {
      return mappedChildren !== existingChildren ? { ...node, replyNodes: mappedChildren } : node;
    }
    return {
      ...node,
      replyNodes: [...pending, ...mappedChildren],
    };
  });
}

export function mergeOptimisticThreadComments(input: {
  indexerComments: LegacyComment[];
  optimisticComments: LegacyComment[];
  optimisticRootComments: LegacyComment[];
  optimisticRepliesByParent: Record<string, LegacyComment[]>;
  optimisticPointDeltas: Record<string, number>;
  threadFilter: ThreadFilter;
}): LegacyComment[] {
  const {
    indexerComments,
    optimisticComments,
    optimisticRootComments,
    optimisticRepliesByParent,
    optimisticPointDeltas,
    threadFilter,
  } = input;

  // H-27: Prune optimistic replies & roots against ALL IDs anywhere in `indexerComments`.
  const allIndexerIds = collectAllCommentIds(indexerComments);

  let baseRoots = indexerComments;
  if (threadFilter === "all") {
    const seenRootIds = new Set(allIndexerIds);
    const pendingRoots: LegacyComment[] = [];
    for (const c of [...optimisticRootComments, ...optimisticComments]) {
      if (!c?._id || seenRootIds.has(c._id)) continue;
      seenRootIds.add(c._id);
      pendingRoots.push(c);
    }
    if (pendingRoots.length > 0) {
      baseRoots = [...pendingRoots, ...indexerComments];
    }
  }

  // Merge optimistic replies across BOTH `indexerComments` and optimistic roots,
  // then apply `optimisticPointDeltas` recursively across the full tree.
  const withReplies = mergeOptimisticRepliesIntoTree(
    baseRoots,
    optimisticRepliesByParent,
    allIndexerIds,
  );
  return applyPointDeltasToTree(withReplies, optimisticPointDeltas);
}

const SelectedItemComments: React.FC<{
  pathPrefix?: string;
  categoryKey?: string;
  itemId?: string;
  hasSiblingItemMeta?: boolean;
  refreshSignal?: number;
  optimisticComments?: LegacyComment[];
  onTotalCountChange?: (totalCount: number) => void;
}> = ({
  pathPrefix: pathPrefixProp,
  categoryKey: categoryKeyProp,
  itemId: itemIdProp,
  hasSiblingItemMeta = false,
  refreshSignal = 0,
  optimisticComments = EMPTY_OPTIMISTIC,
  onTotalCountChange,
}) => {
  const { id: paramItemId } = useParams<{ id: string }>();
  const routeItemId = itemIdProp ?? paramItemId;
  const resolvedPathPrefix =
    pathPrefixProp ??
    (categoryKeyProp ? pathPrefixForCategoryKey(categoryKeyProp) : undefined) ??
    (typeof localStorage !== "undefined"
      ? localStorage.getItem("tnItemPathPrefix") || "/crypto"
      : "/crypto");

  const isPrivateBoard = isPrivateHeadlineBoard(categoryKeyProp, resolvedPathPrefix);
  const initialCachedThread = !isPrivateBoard
    ? readCachedItemThread(resolvedPathPrefix, routeItemId, {
        sort: "reputation",
        filter: "all",
      })
    : null;

  // Keep indexer-fetched comments separate from optimistic comments so Watchdog never masks censorship (H7).
  const [indexerComments, setIndexerComments] = useState<LegacyComment[]>(
    () => initialCachedThread?.comments ?? [],
  );
  const [optimisticPointDeltas, setOptimisticPointDeltas] = useState<Record<string, number>>({});
  const [optimisticRootComments, setOptimisticRootComments] = useState<LegacyComment[]>([]);
  const [optimisticRepliesByParent, setOptimisticRepliesByParent] = useState<
    Record<string, LegacyComment[]>
  >({});
  const [threadLoaded, setThreadLoaded] = useState<boolean>(() => Boolean(initialCachedThread));
  const [readMeta, setReadMeta] = useState<ThreadReadMeta | null>(
    () => initialCachedThread?.meta ?? null,
  );
  const [pageNumber, setPageNumber] = useState(0);
  const [threadSort, setThreadSort] = useState<ThreadSort>("reputation");
  const [threadFilter, setThreadFilter] = useState<ThreadFilter>("all");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const lastLoadedItemIdRef = useRef<string | undefined>(
    initialCachedThread ? routeItemId : undefined,
  );

  const { authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();
  const { itemComments, itemCommentsMeta, activeItemBounty, setActiveItemBounty } = usePopup();

  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;

  const onTotalCountChangeRef = useRef(onTotalCountChange);
  onTotalCountChangeRef.current = onTotalCountChange;

  // Parallelism: Public boards fetch Comment Protocol threads immediately in parallel with
  // `GET /items/:id` (cutting 400-800ms waterfall). Only the private Postgres-only board waits
  // for `CryptoSelectedItem` metadata.
  const waitingForItemMeta =
    isPrivateBoard &&
    Boolean(routeItemId) &&
    (hasSiblingItemMeta
      ? !(itemCommentsMeta?.itemId === routeItemId && itemCommentsMeta?.status === "ready")
      : itemCommentsMeta?.itemId === routeItemId && itemCommentsMeta?.status === "loading");

  const legacyCommentIds = useMemo(
    () => (Array.isArray(itemComments) && itemComments.length > 0 ? itemComments : null),
    [itemComments],
  );
  const legacyIdsKey = useMemo(
    () => (legacyCommentIds ? legacyCommentIds.join(",") : ""),
    [legacyCommentIds],
  );
  const legacyIdsRef = useRef<string[] | undefined>(undefined);
  legacyIdsRef.current = legacyCommentIds ?? undefined;

  const needsAuthForLegacy = (Boolean(legacyIdsKey) || isPrivateBoard) && authenticated;

  // M7: Reset per-thread UI state ONLY when navigating between items (hydrating from cache when available).
  useEffect(() => {
    setPageNumber(0);
    setCollapsedIds(new Set());
    setReplyingToId(null);
    setOptimisticPointDeltas({});
    setOptimisticRootComments([]);
    setOptimisticRepliesByParent({});
    const cached = !isPrivateBoard
      ? readCachedItemThread(resolvedPathPrefix, routeItemId, {
          sort: "reputation",
          filter: "all",
        })
      : null;
    if (cached) {
      setIndexerComments(cached.comments);
      setReadMeta(cached.meta);
      setThreadLoaded(true);
      lastLoadedItemIdRef.current = routeItemId;
    } else {
      setReadMeta(null);
      if (lastLoadedItemIdRef.current !== routeItemId) {
        setIndexerComments([]);
        setThreadLoaded(false);
      }
    }
  }, [routeItemId, isPrivateBoard, resolvedPathPrefix]);

  useEffect(() => {
    setPageNumber(0);
  }, [threadSort, threadFilter]);

  useEffect(() => {
    if (waitingForItemMeta) {
      if (lastLoadedItemIdRef.current !== routeItemId) {
        setThreadLoaded(false);
      }
      return;
    }
    let cancelled = false;
    const isItemSwitch = lastLoadedItemIdRef.current !== routeItemId;
    const cached =
      !isPrivateBoard && refreshSignal === 0 && localRefresh === 0
        ? readCachedItemThread(resolvedPathPrefix, routeItemId, {
            sort: threadSort,
            filter: threadFilter,
            legacyCommentIds: legacyIdsRef.current,
          })
        : null;

    if (cached) {
      setIndexerComments(cached.comments);
      setReadMeta(cached.meta);
      setThreadLoaded(true);
      lastLoadedItemIdRef.current = routeItemId;
      if (cached.fresh && !legacyIdsKey) {
        return;
      }
    } else if (isItemSwitch) {
      setThreadLoaded(false);
    }

    void (async () => {
      try {
        const token = needsAuthForLegacy
          ? await getAccessTokenRef.current().catch(() => null)
          : null;
        const fetched = await fetchItemThreadComments(
          resolvedPathPrefix,
          routeItemId,
          categoryKeyProp,
          {
            sort: threadSort,
            filter: threadFilter,
            forceFresh: refreshSignal > 0 || localRefresh > 0,
            onReadMeta: (meta) => {
              if (!cancelled) setReadMeta(meta);
            },
            onPartialComments: (partial) => {
              if (cancelled) return;
              setIndexerComments(partial);
              setThreadLoaded(true);
              lastLoadedItemIdRef.current = routeItemId;
            },
          },
          legacyIdsRef.current,
          token,
        );
        if (cancelled) return;
        setIndexerComments(fetched || []);
        setThreadLoaded(true);
        lastLoadedItemIdRef.current = routeItemId;
      } catch (error) {
        console.error("Error fetching comments:", error);
        if (!cancelled) {
          if (isItemSwitch) setIndexerComments([]);
          setReadMeta({
            customIndexerOrigin: null,
            readError: error instanceof Error ? error.message : "Failed to load comments.",
            usedFallbackToCanonical: false,
          });
          setThreadLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    waitingForItemMeta,
    resolvedPathPrefix,
    routeItemId,
    categoryKeyProp,
    isPrivateBoard,
    threadSort,
    threadFilter,
    legacyIdsKey,
    needsAuthForLegacy,
    refreshSignal,
    localRefresh,
  ]);

  // H-27: Prune optimistic replies & local root creations once their IDs land anywhere in `indexerComments`.
  useEffect(() => {
    if (indexerComments.length === 0) return;
    const allIndexerIds = collectAllCommentIds(indexerComments);
    setOptimisticRootComments((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((c) => c._id && !allIndexerIds.has(c._id));
      return next.length === prev.length ? prev : next;
    });
    setOptimisticRepliesByParent((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: Record<string, LegacyComment[]> = {};
      for (const k of keys) {
        const filtered = (prev[k] ?? []).filter((r) => r._id && !allIndexerIds.has(r._id));
        if (filtered.length !== (prev[k] ?? []).length) changed = true;
        if (filtered.length > 0) next[k] = filtered;
      }
      return changed ? next : prev;
    });
  }, [indexerComments]);

  const handleOptimisticReplyPosted = useCallback((parentId: string | null, created?: LegacyComment) => {
    if (created) {
      if (parentId) {
        setOptimisticRepliesByParent((prev) => {
          const cur = prev[parentId] ?? [];
          return {
            ...prev,
            [parentId]: [created, ...cur.filter((r) => r._id !== created._id)],
          };
        });
      } else {
        setOptimisticRootComments((prev) => [
          created,
          ...prev.filter((c) => c._id !== created._id),
        ]);
      }
    }
    setLocalRefresh((n) => n + 1);
  }, []);

  const comments = useMemo(
    () =>
      mergeOptimisticThreadComments({
        indexerComments,
        optimisticComments,
        optimisticRootComments,
        optimisticRepliesByParent,
        optimisticPointDeltas,
        threadFilter,
      }),
    [
      indexerComments,
      optimisticComments,
      optimisticRootComments,
      optimisticPointDeltas,
      optimisticRepliesByParent,
      threadFilter,
    ],
  );

  useEffect(() => {
    if (!threadLoaded || threadFilter !== "all" || !onTotalCountChangeRef.current) return;
    const total = comments.reduce((sum, c) => sum + 1 + countCommentTree(c), 0);
    onTotalCountChangeRef.current(total);
  }, [comments, threadLoaded, threadFilter]);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const indexerCommentsRef = useRef<LegacyComment[]>([]);
  indexerCommentsRef.current = indexerComments;

  const adjustCommentPoints = useCallback((commentId: string, delta: number) => {
    if (hasCommentIdInTree(indexerCommentsRef.current, commentId)) {
      setIndexerComments((prev) => adjustPointsInTree(prev, commentId, delta));
    } else {
      setOptimisticPointDeltas((cur) => ({
        ...cur,
        [commentId]: (cur[commentId] ?? 0) + delta,
      }));
    }
  }, []);

  const { handleVoteComment } = useCommentVote({
    onAdjustPoints: adjustCommentPoints,
    categoryKey: categoryKeyProp,
    pathPrefix: resolvedPathPrefix,
  });

  const handleBountyAwarded = useCallback(
    (winnerCommentId: string, txSignature: string) => {
      if (!activeItemBounty) return;
      setActiveItemBounty({
        ...activeItemBounty,
        bountyWinnerCommentId: winnerCommentId,
        bountyAwardedTx: txSignature,
      });
    },
    [activeItemBounty, setActiveItemBounty],
  );

  const handleResetCustomIndexer = useCallback(() => {
    try {
      saveCustomIndexerOrigin(null);
    } catch {
      /* ignore storage errors */
    }
    setReadMeta(null);
    setLocalRefresh((n) => n + 1);
  }, []);

  const threadBounty =
    activeItemBounty && (!routeItemId || activeItemBounty.itemId === routeItemId)
      ? activeItemBounty
      : null;

  const canAwardBounty =
    Boolean(threadBounty) &&
    !threadBounty?.bountyAwardedTx &&
    Boolean(username) &&
    threadBounty?.itemAuthor === username;

  const pageStart = pageNumber * COMMENTS_PER_PAGE;
  const pageComments = comments.slice(pageStart, pageStart + COMMENTS_PER_PAGE);
  const hasNextPage = pageStart + COMMENTS_PER_PAGE < comments.length;

  return (
    <div>
      <ThreadTrustControls
        sort={threadSort}
        filter={threadFilter}
        onSortChange={setThreadSort}
        onFilterChange={setThreadFilter}
        pathPrefix={isPrivateBoard ? undefined : resolvedPathPrefix}
        itemId={isPrivateBoard ? undefined : routeItemId}
      />
      {readMeta?.readError ? (
        <div
          role="status"
          style={{
            fontSize: "11px",
            color: "#6b4400",
            backgroundColor: "#fffbeb",
            border: "1px solid #f5d08a",
            borderRadius: "4px",
            padding: "5px 9px",
            marginBottom: "8px",
            marginLeft: "4px",
            maxWidth: "740px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
            fontFamily: "Verdana, Geneva, sans-serif",
          }}
        >
          <span>⚠ {readMeta.readError}</span>
          {readMeta.customIndexerOrigin ? (
            <button
              type="button"
              onClick={handleResetCustomIndexer}
              style={{
                fontSize: "10px",
                padding: "1px 6px",
                backgroundColor: "#ffffff",
                border: "1px solid #d97706",
                borderRadius: "3px",
                color: "#92400e",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reset Indexer
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setLocalRefresh((n) => n + 1)}
              style={{
                fontSize: "10px",
                padding: "1px 6px",
                backgroundColor: "#ffffff",
                border: "1px solid #d97706",
                borderRadius: "3px",
                color: "#92400e",
                cursor: "pointer",
              }}
            >
              Retry
            </button>
          )}
        </div>
      ) : null}
      {!isPrivateBoard ? (
        <ForceIncludeWatchdogBar
          pathPrefix={resolvedPathPrefix}
          itemId={routeItemId}
          loadedComments={indexerComments}
          threadLoaded={threadLoaded}
          filterIsAll={threadFilter === "all"}
          onIngested={() => setLocalRefresh((n) => n + 1)}
        />
      ) : null}
      {!threadLoaded && comments.length === 0 ? (
        <div
          style={{
            fontSize: "11px",
            color: "#828282",
            padding: "8px 4px",
            fontFamily: "Verdana, Geneva, sans-serif",
          }}
        >
          Loading comments...
        </div>
      ) : null}
      {pageComments.map((comment) => {
        if (!comment) return null;
        const isPrivateComment =
          isPrivateBoard || isPrivateHeadlineBoard(comment.category, resolvedPathPrefix);
        const isUpvoted =
          (!comment.isLegacy || isPrivateComment) && upvotedSubmissionIds.has(comment._id);
        const isCollapsed = collapsedIds.has(comment._id);
        const hiddenCount = 1 + countCommentTree(comment);
        const resolvedItemId = String(routeItemId || comment.item || "");

        return (
          <div key={comment._id} style={{ marginBottom: "14px" }}>
            <div className="default">
              <div style={{ marginTop: "2px", marginBottom: isCollapsed ? "2px" : "-10px" }}>
                <CommentHeader
                  comment={comment}
                  isUpvoted={isUpvoted}
                  onVote={handleVoteComment}
                  voteClassVariant="comment"
                  isCollapsed={isCollapsed}
                  hiddenCount={hiddenCount}
                  onToggleCollapse={toggleCollapse}
                  showTipButton
                  isPrivateBoard={isPrivateComment}
                  bounty={threadBounty}
                  canAwardBounty={canAwardBounty}
                  onBountyAwarded={handleBountyAwarded}
                />
              </div>
              {!isCollapsed ? (
                <>
                  <br />
                  <div className="comment">
                    <div className="commtext c00" style={{ marginLeft: "40px" }}>
                      {comment.comment}
                    </div>
                    <div style={{ marginLeft: "40px" }}>
                      <p>
                        <u>
                          <a
                            className="reply"
                            href={`${resolvedPathPrefix}/comments/selected/${encodeURIComponent(comment._id)}`}
                            id={`${comment._id}&`}
                            rel="nofollow"
                            style={{ cursor: "pointer" }}
                            onClick={(e) => {
                              e.preventDefault();
                              setReplyingToId((cur) => (cur === comment._id ? null : comment._id));
                            }}
                          >
                            {replyingToId === comment._id ? "close reply" : "reply"}
                          </a>
                        </u>
                      </p>
                      {replyingToId === comment._id ? (() => {
                        const effectiveParentId =
                          comment.isLegacy && !isPrivateComment ? null : comment._id;
                        return (
                          <InlineReplyBox
                            parentId={effectiveParentId}
                            parentAuthor={comment.author}
                            parentAuthorWallet={comment.authorOwnerWallet || comment.authorWallet}
                            itemId={resolvedItemId}
                            pathPrefix={resolvedPathPrefix}
                            onCancel={() => setReplyingToId(null)}
                            onSuccess={(created) => {
                              setReplyingToId(null);
                              handleOptimisticReplyPosted(effectiveParentId, created);
                            }}
                          />
                        );
                      })() : null}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
            {!isCollapsed && (comment.replyNodes?.length || comment.replies?.length) ? (
              <div style={{ marginLeft: "40px", marginTop: "12px" }}>
                <RenderReplies
                  replies={comment.replies}
                  replyNodes={comment.replyNodes}
                  pathPrefix={resolvedPathPrefix}
                  itemId={resolvedItemId}
                  bounty={threadBounty}
                  onReplyPosted={(parentId, created) =>
                    handleOptimisticReplyPosted(parentId ?? null, created)
                  }
                  onAdjustPoints={adjustCommentPoints}
                  onBountyAwarded={handleBountyAwarded}
                />
              </div>
            ) : null}
          </div>
        );
      })}

      {pageNumber > 0 || hasNextPage ? (
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            marginTop: "20px",
            marginLeft: "30px",
          }}
        >
          {pageNumber > 0 ? (
            <div
              id="back-page"
              style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
              onClick={() => setPageNumber((prevPage) => Math.max(0, prevPage - 1))}
            >
              Back
            </div>
          ) : null}
          {hasNextPage ? (
            <div
              id="next-page"
              style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
              onClick={() => setPageNumber((prevPage) => prevPage + 1)}
            >
              Next
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default SelectedItemComments;
