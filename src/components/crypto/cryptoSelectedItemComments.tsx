import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { usePopup } from "../../assets/providers/popupContext";
import RenderReplies from "./renderReplies";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";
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
import { timeSince } from "../../lib/safeUrl";
import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";

const SelectedItemComments: React.FC<{ refreshSignal?: number }> = ({ refreshSignal = 0 }) => {
  const { id: routeItemId } = useParams<{ id: string }>();
  const [comments, setComments] = useState<LegacyComment[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const [threadSort, setThreadSort] = useState<ThreadSort>("reputation");
  const [threadFilter, setThreadFilter] = useState<ThreadFilter>("all");
  const { login, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();
  const { itemComments } = usePopup();

  const loadComments = useCallback(async () => {
    try {
      return await fetchItemThreadComments(undefined, routeItemId, undefined, {
        sort: threadSort,
        filter: threadFilter,
      });
    } catch (error) {
      console.error("Error fetching comments:", error);
      return [];
    }
  }, [routeItemId, threadSort, threadFilter]);

  useEffect(() => {
    let cancelled = false;
    void loadComments().then((list) => {
      if (!cancelled) setComments(list || []);
    });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, itemComments, refreshSignal, loadComments]);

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
        return (
          <div key={comment._id} style={{ marginBottom: "14px" }}>
            <div className="default">
              <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
                <span className="comhead">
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
                  </Link>{" "}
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
                  <CommentTipButton commentId={comment._id} authorLabel={comment.author ?? ""} />{" "}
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
                </span>
              </div>
              <br />
              <div className="comment">
                <div className="commtext c00" style={{ marginLeft: "40px" }}>
                  {comment.comment}
                </div>
                <div style={{ marginLeft: "40px" }}>
                  <p>
                    <u>
                      <Link
                        className="reply"
                        to={`${prefix}/comments/selected/${comment._id}`}
                        id={`${comment._id}&`}
                        rel="nofollow"
                        style={{ cursor: "pointer" }}
                        onClick={(e) => {
                          const viewer = username ?? localStorage.getItem("username");
                          if (!viewer || viewer === "null") {
                            e.preventDefault();
                            login();
                            return;
                          }
                          localStorage.setItem("selectedCommentIn", String(comment._id));
                        }}
                      >
                        reply
                      </Link>
                    </u>
                  </p>
                </div>
              </div>
            </div>
            {(comment.replyNodes?.length || comment.replies?.length) ? (
              <div style={{ marginLeft: "40px", marginTop: "12px" }}>
                <RenderReplies
                  replies={comment.replies}
                  replyNodes={comment.replyNodes}
                  pathPrefix={prefix}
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
