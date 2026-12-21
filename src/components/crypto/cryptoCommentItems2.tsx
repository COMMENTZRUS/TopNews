import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import RenderReplies from "./renderReplies";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { fetchRecentComments, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { timeSince } from "../../lib/safeUrl";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommenterEmojiBadges } from "../commentProtocol/CommenterEmojiBadges";
import { HumanityVerifiedBadge } from "../commentProtocol/HumanityVerifiedBadge";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";

type CommentsPageProps = { categoryKey?: string; pathPrefix?: string };

const CommentsPage: React.FC<CommentsPageProps> = ({ categoryKey = "Crypto", pathPrefix }) => {
  const apiCategory = categoryKey;
  const basePathPrefix = pathPrefix ?? pathPrefixForCategoryKey(apiCategory);
  const [comments, setComments] = useState<LegacyComment[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { login, authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();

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
  }, [pageNumber, apiCategory, authenticated, getAccessToken, refreshNonce]);

  const adjustPoints = useCallback((id: string, delta: number) => {
    setComments((prev) =>
      prev.map((c) => (c._id === id ? { ...c, points: c.points + delta } : c)),
    );
  }, []);

  const { handleVoteComment } = useCommentVote({ onAdjustPoints: adjustPoints });

  return (
    <div>
      {comments.map((comment) => {
        const isUpvoted = !comment.isLegacy && upvotedSubmissionIds.has(comment._id);
        const itemId = String(comment.item ?? "").trim();
        const replyQuery = itemId ? `?item=${encodeURIComponent(itemId)}` : "";

        return (
          <div key={comment._id} style={{ marginBottom: "14px" }}>
            <div className="default">
              <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
                <span className="comhead">
                  {!comment.isLegacy ? (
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
                        onClick={() =>
                          void handleVoteComment(comment._id, true, comment.isLegacy, comment.cid)
                        }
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
                  {comment.author ? (
                    <Link
                      className="cnUser"
                      style={{ cursor: "pointer" }}
                      to={`/user/${encodeURIComponent(String(comment.author))}`}
                      onClick={() => {
                        localStorage.setItem("SelectedUser", String(comment.author));
                      }}
                    >
                      {comment.author}
                    </Link>
                  ) : (
                    <span className="cnUser">anon</span>
                  )}
                  <Og69Badge verified={comment.og69Verified} />
                  <StreakBadge days={comment.streakDays} />
                  <CommenterEmojiBadges badges={comment.authorBadges} username={comment.author} />{" "}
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
                  {!comment.isLegacy ? (
                    <>
                      <CommentTrustBadge
                        commitmentStatus={comment.commitmentStatus}
                        verifiedOnChain={comment.verifiedOnChain}
                        humanityTier={comment.humanityTier}
                        onChainBatchId={comment.onChainBatchId}
                        commitTxSignature={comment.commitTxSignature}
                        arweaveTxId={comment.arweaveTxId}
                        arweaveUrl={comment.arweaveUrl}
                        source={comment.source}
                        forceIncludeTxSig={comment.forceIncludeTxSig}
                        contentAddressed={comment.contentAddressed}
                        localVerification={comment.localVerification}
                        authorWallet={comment.authorWallet}
                        commentId={comment._id}
                      />
                      <HumanityVerifiedBadge verified={comment.humanityVerified} />{" "}
                    </>
                  ) : null}
                  {itemId ? (
                    <span>
                      <Link
                        className="cnContext"
                        style={{ cursor: "pointer" }}
                        id={`${itemId}%`}
                        to={itemThreadHref(basePathPrefix, itemId)}
                        onClick={() =>
                          primeItemThreadNavigation(basePathPrefix, apiCategory, itemId)
                        }
                      >
                        | context
                      </Link>{" "}
                    </span>
                  ) : null}
                  {!comment.isLegacy ? (
                    <a
                      style={{
                        visibility: isUpvoted ? "visible" : "hidden",
                        pointerEvents: isUpvoted ? "auto" : "none",
                        cursor: "pointer",
                      }}
                      id={`${comment._id}$`}
                      className="cnCommentDownVote"
                      onClick={() =>
                        void handleVoteComment(comment._id, false, comment.isLegacy, comment.cid)
                      }
                    >
                      | unvote
                    </a>
                  ) : null}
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
                        to={`${basePathPrefix}/comments/selected/${encodeURIComponent(comment._id)}${replyQuery}`}
                        onClick={(e) => {
                          const viewer = username ?? localStorage.getItem("username");
                          if (!viewer || viewer === "null") {
                            e.preventDefault();
                            login();
                            return;
                          }
                          localStorage.setItem("selectedCommentIn", comment._id);
                          if (itemId) {
                            primeItemThreadNavigation(basePathPrefix, apiCategory, itemId);
                          }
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
                  itemId={itemId}
                  onReplyPosted={() => setRefreshNonce((n) => n + 1)}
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
