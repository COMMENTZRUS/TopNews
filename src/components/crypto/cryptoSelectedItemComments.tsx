import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { usePopup } from "../../assets/providers/popupContext";
import RenderReplies from "./renderReplies";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";
import { InlineReplyBox } from "../commentProtocol/InlineReplyBox";
import { AwardBountyButton, WinningAnswerBadge } from "../commentProtocol/BountyBadge";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import {
  fetchItemThreadComments,
  voteComment,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import { ThreadTrustControls } from "../commentProtocol/ThreadTrustControls";
import { ThreadIntelligenceBar } from "../commentProtocol/ThreadIntelligenceBar";
import { WorldIdVerifyLink } from "../commentProtocol/WorldIdVerifyLink";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import { timeSince } from "../../lib/safeUrl";
import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";

function countCommentTree(comment: LegacyComment): number {
  if (comment.replyNodes?.length) {
    return comment.replyNodes.reduce(
      (sum, child) => sum + 1 + countCommentTree(child),
      0,
    );
  }
  return comment.replies?.length ?? 0;
}

const SelectedItemComments: React.FC<{
  refreshSignal?: number;
  optimisticComments?: LegacyComment[];
  onTotalCountChange?: (totalCount: number) => void;
}> = ({ refreshSignal = 0, optimisticComments = [], onTotalCountChange }) => {
  const { id: routeItemId } = useParams<{ id: string }>();
  const [comments, setComments] = useState<LegacyComment[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const [threadSort, setThreadSort] = useState<ThreadSort>("reputation");
  const [threadFilter, setThreadFilter] = useState<ThreadFilter>("all");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);

  const { login, authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();
  const { itemComments, activeItemBounty, setActiveItemBounty } = usePopup();

  const loadComments = useCallback(async () => {
    try {
      const token =
        authenticated && Array.isArray(itemComments) && itemComments.length > 0
          ? await getAccessToken()
          : null;
      return await fetchItemThreadComments(
        undefined,
        routeItemId,
        undefined,
        {
          sort: threadSort,
          filter: threadFilter,
        },
        itemComments,
        token,
      );
    } catch (error) {
      console.error("Error fetching comments:", error);
      return [];
    }
  }, [routeItemId, threadSort, threadFilter, itemComments, authenticated, getAccessToken]);

  useEffect(() => {
    let cancelled = false;
    void loadComments().then((list) => {
      if (cancelled) return;
      const fetched = list || [];
      const nextList =
        optimisticComments.length === 0
          ? fetched
          : (() => {
              const fetchedIds = new Set(fetched.map((c) => c._id));
              const pending = optimisticComments.filter((c) => c._id && !fetchedIds.has(c._id));
              return [...pending, ...fetched];
            })();
      setComments(nextList);
      if (onTotalCountChange && threadFilter === "all") {
        const total = nextList.reduce((sum, c) => sum + 1 + countCommentTree(c), 0);
        onTotalCountChange(total);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    pageNumber,
    itemComments,
    refreshSignal,
    localRefresh,
    loadComments,
    optimisticComments,
    onTotalCountChange,
    threadFilter,
  ]);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteComment = async (id: string) => {
    setComments((prev) => prev.filter((comment) => comment._id !== id));
  };

  const handleVoteComment = async (id: string, isUpvote: boolean) => {
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      markItemUpvotedLocal(id, isUpvote);
      setComments((prev) =>
        prev.map((c) =>
          c._id === id ? { ...c, points: c.points + (isUpvote ? 1 : -1) } : c,
        ),
      );
      await voteComment(id, isUpvote, token);
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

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

  const threadBounty =
    activeItemBounty && (!routeItemId || activeItemBounty.itemId === routeItemId)
      ? activeItemBounty
      : null;

  const canAwardBounty =
    Boolean(threadBounty) &&
    !threadBounty?.bountyAwardedTx &&
    Boolean(username) &&
    threadBounty?.itemAuthor === username;

  return (
    <div>
      <ThreadTrustControls
        sort={threadSort}
        filter={threadFilter}
        onSortChange={setThreadSort}
        onFilterChange={setThreadFilter}
      />
      {comments[0]?.item ? (
        <ThreadIntelligenceBar
          pathPrefix={pathPrefixForCategoryKey(comments[0].category)}
          itemId={String(comments[0].item)}
        />
      ) : null}
      {comments.map((comment) => {
        if (!comment) return null;
        const prefix = pathPrefixForCategoryKey(comment.category);
        const isUpvoted = upvotedSubmissionIds.has(comment._id);
        const isCollapsed = collapsedIds.has(comment._id);
        const hiddenCount = 1 + countCommentTree(comment);
        const resolvedItemId = String(routeItemId || comment.item || "");
        const isWinner =
          Boolean(threadBounty?.bountyAwardedTx) &&
          threadBounty?.bountyWinnerCommentId === comment._id;

        return (
          <div key={comment._id} style={{ marginBottom: "14px" }}>
            <div className="default">
              <div style={{ marginTop: "2px", marginBottom: isCollapsed ? "2px" : "-10px" }}>
                <span className="comhead">
                  {!isCollapsed ? (
                    <span
                      style={{
                        fontSize: "10px",
                        marginRight: "4px",
                        marginLeft: "4px",
                      }}
                    >
                      <img
                        style={{
                          cursor: "pointer",
                          marginRight: "8px",
                          visibility: isUpvoted ? "hidden" : "visible",
                        }}
                        id={comment._id}
                        onClick={() => void handleVoteComment(comment._id, true)}
                        src="/tpp.png"
                        height="18"
                        width="18"
                        loading="lazy"
                        decoding="async"
                        alt="Upvote"
                        className="cnCommentUpVote"
                      />
                    </span>
                  ) : null}
                  <Link
                    id={`${comment._id}*`}
                    className="cnUser"
                    style={{ cursor: "pointer" }}
                    to={
                      comment.author
                        ? `/user/${encodeURIComponent(String(comment.author))}`
                        : "/user"
                    }
                    onClick={() => {
                      localStorage.setItem("SelectedUser", String(comment.author ?? ""));
                    }}
                  >
                    {comment.author}
                  </Link>
                  <Og69Badge verified={comment.og69Verified} />
                  <StreakBadge days={comment.streakDays} />{" "}
                  <span
                    className="age"
                    title={comment.createdAt}
                    style={{ pointerEvents: "none", cursor: "default" }}
                  >
                    | {timeSince(comment.createdAt)}
                  </span>{" "}
                  <span style={{ pointerEvents: "none", cursor: "default" }}>
                    | {comment.points} points
                  </span>{" "}
                  <button
                    type="button"
                    onClick={() => toggleCollapse(comment._id)}
                    aria-label={isCollapsed ? "Expand comment thread" : "Collapse comment thread"}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#828282",
                      cursor: "pointer",
                      fontSize: "10px",
                      padding: "0 3px",
                      fontFamily: "inherit",
                    }}
                  >
                    {isCollapsed ? `[+${hiddenCount} more]` : "[-]"}
                  </button>{" "}
                  {!isCollapsed ? (
                    <>
                      {!comment.isLegacy ? (
                        <>
                          <CommentTrustBadge
                            commitmentStatus={comment.commitmentStatus}
                            verifiedOnChain={comment.verifiedOnChain}
                            humanityTier={comment.humanityTier}
                            onChainBatchId={comment.onChainBatchId}
                            authorWallet={comment.authorWallet}
                            commentId={comment._id}
                            authorReputation={comment.authorReputation}
                            categoryTag={comment.categoryTag}
                            hasActiveStake={comment.hasActiveStake}
                            commentKind={comment.commentKind}
                          />{" "}
                          <WorldIdVerifyLink
                            wallet={comment.authorWallet}
                            humanityTier={comment.humanityTier}
                          />{" "}
                        </>
                      ) : null}
                      <CommentTipButton commentId={comment._id} authorLabel={comment.author ?? ""} />{" "}
                      {isWinner && threadBounty?.bountyAwardedTx ? (
                        <WinningAnswerBadge
                          amount={threadBounty.bountyAmount}
                          mint={threadBounty.bountyMint}
                          txSignature={threadBounty.bountyAwardedTx}
                        />
                      ) : canAwardBounty && threadBounty ? (
                        <AwardBountyButton
                          bounty={threadBounty}
                          commentId={comment._id}
                          recipientUsername={comment.author}
                          onAwarded={handleBountyAwarded}
                        />
                      ) : null}
                      <span>
                        <Link
                          className="cnContext"
                          style={{ cursor: "pointer" }}
                          id={`${comment.item}%`}
                          to={itemThreadHref(prefix, String(comment.item ?? ""))}
                          onClick={() =>
                            primeItemThreadNavigation(prefix, comment.category, String(comment.item ?? ""))
                          }
                        >
                          | context
                        </Link>{" "}
                      </span>
                      <ThreadModerationLink
                        author={comment.author}
                        viewerName={username}
                        anchorId={`${comment._id}[`}
                        onClick={() => void handleDeleteComment(comment._id)}
                      />{" "}
                      <a
                        style={{
                          visibility: isUpvoted ? "visible" : "hidden",
                          pointerEvents: isUpvoted ? "auto" : "none",
                          cursor: "pointer",
                        }}
                        id={`${comment._id}$`}
                        className="cnCommentDownVote"
                        onClick={() => void handleVoteComment(comment._id, false)}
                      >
                        | unvote
                      </a>
                    </>
                  ) : null}
                </span>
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
                            href={`${prefix}/comments/selected/${encodeURIComponent(comment._id)}`}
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
                      {replyingToId === comment._id ? (
                        <InlineReplyBox
                          parentId={comment.isLegacy ? null : comment._id}
                          parentAuthor={comment.author}
                          parentAuthorWallet={comment.authorWallet}
                          itemId={resolvedItemId}
                          pathPrefix={prefix}
                          onCancel={() => setReplyingToId(null)}
                          onSuccess={() => {
                            setReplyingToId(null);
                            setLocalRefresh((n) => n + 1);
                          }}
                        />
                      ) : null}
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
                  pathPrefix={prefix}
                  itemId={resolvedItemId}
                  bounty={threadBounty}
                  onReplyPosted={() => setLocalRefresh((n) => n + 1)}
                  onBountyAwarded={handleBountyAwarded}
                />
              </div>
            ) : null}
          </div>
        );
      })}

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
            onClick={() => setPageNumber((prevPage) => prevPage - 1)}
          >
            Back
          </div>
        ) : null}
        {comments.length >= 30 ? (
          <div
            id="next-page"
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setPageNumber((prevPage) => prevPage + 1)}
          >
            Next
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default SelectedItemComments;
