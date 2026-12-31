import React, { useCallback, useEffect, useState } from "react";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import {
  enrichCommentsWithAuthors,
  fetchLegacyRepliesByIds,
  fetchSingleComment,
  isPrivateHeadlineBoard,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import { categoryKeyForPathPrefix, pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { CommentHeader } from "../commentProtocol/CommentHeader";
import { InlineReplyBox } from "../commentProtocol/InlineReplyBox";
import type { ItemBountyInfo } from "../commentProtocol/BountyBadge";

function countSubtreeReplies(reply: LegacyComment): number {
  if (reply.replyNodes?.length) {
    return reply.replyNodes.reduce(
      (sum, child) => sum + 1 + countSubtreeReplies(child),
      0,
    );
  }
  return reply.replies?.length ?? 0;
}

const fetchReplies = async (
  replyIds: string[],
  category?: string,
  itemId?: string,
  accessToken?: string | null,
  isPrivateBoard = false,
): Promise<LegacyComment[]> => {
  try {
    // M7: Batch-fetch legacy replies first and enrich once, avoiding N+1 fetchSingleComment calls.
    const legacyRows = await fetchLegacyRepliesByIds(replyIds, category, itemId, accessToken);
    const enrichedLegacy =
      legacyRows.length > 0 ? await enrichCommentsWithAuthors(legacyRows, false) : [];
    const foundById = new Map<string, LegacyComment>();
    for (const row of enrichedLegacy) {
      if (row._id) foundById.set(row._id, row);
    }

    const missingIds = replyIds.filter((id) => !foundById.has(id));
    // H-V3-1: Private `a-rich-mans-news` replies NEVER fall back to public Comment Protocol.
    if (missingIds.length > 0 && !isPrivateBoard) {
      const protocolRows = await Promise.all(
        missingIds.map((id) =>
          fetchSingleComment(id, { category, itemId, accessToken, isReply: true }),
        ),
      );
      for (const row of protocolRows) {
        if (row?._id) foundById.set(row._id, row);
      }
    }

    return replyIds
      .map((id) => foundById.get(id))
      .filter((c): c is LegacyComment => Boolean(c));
  } catch (error) {
    console.error("Fetch error:", error);
    return [];
  }
};

interface RenderRepliesProps {
  replies?: string[];
  replyNodes?: LegacyComment[];
  pathPrefix?: string;
  itemId?: string;
  depth?: number;
  bounty?: ItemBountyInfo | null;
  onReplyPosted?: (parentId?: string | null, created?: LegacyComment) => void;
  onAdjustPoints?: (commentId: string, delta: number) => void;
  onBountyAwarded?: (winnerCommentId: string, txSignature: string) => void;
}

const RenderReplies: React.FC<RenderRepliesProps> = ({
  replies,
  replyNodes,
  pathPrefix,
  itemId,
  depth = 0,
  bounty,
  onReplyPosted,
  onAdjustPoints,
  onBountyAwarded,
}) => {
  const hasPreloaded = Array.isArray(replyNodes);
  const [nestedReplies, setNestedReplies] = useState<LegacyComment[]>(() =>
    hasPreloaded ? replyNodes : [],
  );
  const [loading, setLoading] = useState<boolean>(() => !hasPreloaded && Boolean(replies?.length));
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const { authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();

  const isPrivateBoard = isPrivateHeadlineBoard(undefined, pathPrefix);
  const resolvedCategory = pathPrefix ? categoryKeyForPathPrefix(pathPrefix) : undefined;

  useEffect(() => {
    setCollapsedIds(new Set());
    setReplyingToId(null);
  }, [itemId]);

  useEffect(() => {
    if (Array.isArray(replyNodes)) {
      setNestedReplies(replyNodes);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const fetchNestedReplies = async () => {
      if (replies && replies.length > 0) {
        setLoading(true);
        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        const fetchedReplies = await fetchReplies(
          replies,
          resolvedCategory,
          itemId,
          token,
          isPrivateBoard,
        );
        if (cancelled) return;
        setNestedReplies(fetchedReplies);
      } else {
        if (!cancelled) setNestedReplies([]);
      }
      if (!cancelled) setLoading(false);
    };

    void fetchNestedReplies();
    return () => {
      cancelled = true;
    };
  }, [replies, replyNodes, resolvedCategory, itemId, authenticated, getAccessToken, isPrivateBoard]);

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const adjustPoints = useCallback(
    (id: string, delta: number) => {
      if (onAdjustPoints) {
        onAdjustPoints(id, delta);
        return;
      }
      setNestedReplies((prev) =>
        prev.map((r) => (r._id === id ? { ...r, points: r.points + delta } : r)),
      );
    },
    [onAdjustPoints],
  );

  const { handleVoteComment } = useCommentVote({
    onAdjustPoints: adjustPoints,
    categoryKey: resolvedCategory,
    pathPrefix,
  });

  const marginLeft = 10 + depth * 20;

  if (loading) {
    return <div style={{ marginLeft }}>Loading...</div>;
  }

  if (nestedReplies.length === 0) {
    return null;
  }

  const canAwardBounty =
    Boolean(bounty) &&
    !bounty?.bountyAwardedTx &&
    Boolean(username) &&
    bounty?.itemAuthor === username;

  return (
    <>
      {nestedReplies.map((reply) => {
        const replyPrefix =
          pathPrefix ?? pathPrefixForCategoryKey(reply.category ?? "Crypto");
        const isPrivateReply =
          isPrivateBoard || isPrivateHeadlineBoard(reply.category, replyPrefix);
        const resolvedItemId = itemId || reply.item || "";
        const isCollapsed = collapsedIds.has(reply._id);
        const isUpvoted =
          (!reply.isLegacy || isPrivateReply) && upvotedSubmissionIds.has(reply._id);
        const hiddenCount = 1 + countSubtreeReplies(reply);

        return (
          <div
            key={reply._id}
            className="athing"
            id={`reply-${reply._id}`}
            style={{
              marginLeft: `${marginLeft}px`,
              marginBottom: "8px",
            }}
          >
            <div className="default">
              <div style={{ marginBottom: isCollapsed ? "2px" : "-10px" }}>
                <CommentHeader
                  comment={reply}
                  isUpvoted={isUpvoted}
                  onVote={handleVoteComment}
                  voteClassVariant="reply"
                  isCollapsed={isCollapsed}
                  hiddenCount={hiddenCount}
                  onToggleCollapse={toggleCollapse}
                  collapseAriaLabel={{
                    expand: "Expand reply thread",
                    collapse: "Collapse reply thread",
                  }}
                  showTipButton
                  isPrivateBoard={isPrivateReply}
                  bounty={bounty}
                  canAwardBounty={canAwardBounty}
                  onBountyAwarded={onBountyAwarded}
                />
              </div>
              {!isCollapsed ? (
                <>
                  <br />
                  <div className="comment">
                    <div className="commtext c00" style={{ marginLeft: "40px" }}>
                      {reply.comment}
                    </div>
                    <div style={{ marginLeft: "40px" }}>
                      <p>
                        <u>
                          <a
                            id={`${reply._id}&`}
                            rel="nofollow"
                            href={`${replyPrefix}/comments/reply/${encodeURIComponent(reply._id)}`}
                            style={{ cursor: "pointer" }}
                            onClick={(e) => {
                              e.preventDefault();
                              setReplyingToId((cur) => (cur === reply._id ? null : reply._id));
                            }}
                          >
                            {replyingToId === reply._id ? "close reply" : "reply"}
                          </a>
                        </u>
                      </p>
                      {replyingToId === reply._id ? (() => {
                        const effectiveParentId =
                          reply.isLegacy && !isPrivateReply ? null : reply._id;
                        return (
                          <InlineReplyBox
                            parentId={effectiveParentId}
                            parentAuthor={reply.author}
                            parentAuthorWallet={reply.authorOwnerWallet || reply.authorWallet}
                            itemId={resolvedItemId}
                            pathPrefix={replyPrefix}
                            onCancel={() => setReplyingToId(null)}
                            onSuccess={(created) => {
                              setReplyingToId(null);
                              onReplyPosted?.(effectiveParentId, created);
                            }}
                          />
                        );
                      })() : null}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
            {!isCollapsed && (reply.replyNodes?.length || reply.replies?.length) ? (
              <div style={{ marginTop: "8px" }}>
                <RenderReplies
                  replies={reply.replies}
                  replyNodes={reply.replyNodes}
                  pathPrefix={replyPrefix}
                  itemId={resolvedItemId}
                  depth={depth + 1}
                  bounty={bounty}
                  onReplyPosted={onReplyPosted}
                  onAdjustPoints={onAdjustPoints}
                  onBountyAwarded={onBountyAwarded}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
};

export default RenderReplies;
