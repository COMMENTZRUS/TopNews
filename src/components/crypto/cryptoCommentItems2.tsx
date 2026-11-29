import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import RenderReplies from "./renderReplies";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { fetchRecentComments, voteComment, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { timeSince } from "../../lib/safeUrl";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";

type CommentsPageProps = { categoryKey?: string; pathPrefix?: string };

const CommentsPage: React.FC<CommentsPageProps> = ({ categoryKey = "Crypto", pathPrefix }) => {
  const apiCategory = resolveCategoryFeedKey(categoryKey);
  const basePathPrefix = pathPrefix ?? pathPrefixForCategoryKey(apiCategory);
  const [comments, setComments] = useState<LegacyComment[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const { login, authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token =
          apiCategory === "a-rich-mans-news" && authenticated
            ? await getAccessToken()
            : null;
        const list = await fetchRecentComments(apiCategory, pageNumber, token);
        if (!cancelled) setComments(list || []);
      } catch (error) {
        console.error("Error fetching comments:", error);
        if (!cancelled) setComments([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageNumber, apiCategory, authenticated, getAccessToken]);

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
      {comments.map((comment) => {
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
                  <CommentTrustBadge
                    commitmentStatus={comment.commitmentStatus}
                    verifiedOnChain={comment.verifiedOnChain}
                    humanityTier={comment.humanityTier}
                    onChainBatchId={comment.onChainBatchId}
                    authorWallet={comment.authorWallet}
                    commentId={comment._id}
                  />{" "}
                  <span>
                    <Link
                      className="cnContext"
                      style={{ cursor: "pointer" }}
                      id={`${comment.item}%`}
                      to={itemThreadHref(basePathPrefix, String(comment.item ?? ""))}
                      onClick={() =>
                        primeItemThreadNavigation(basePathPrefix, apiCategory, String(comment.item ?? ""))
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
                        id={`${comment._id}&`}
                        rel="nofollow"
                        style={{ cursor: "pointer" }}
                        to={`${basePathPrefix}/comments/selected/${encodeURIComponent(comment._id)}`}
                        onClick={(e) => {
                          const viewer = username ?? localStorage.getItem("username");
                          if (!viewer || viewer === "null") {
                            e.preventDefault();
                            login();
                            return;
                          }
                          localStorage.setItem("selectedCommentIn", comment._id);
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
                  pathPrefix={basePathPrefix}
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

export default CommentsPage;
