import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePopup } from "../../assets/providers/popupContext";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { fetchSingleComment, voteComment, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { timeSince } from "../../lib/safeUrl";

const CryptoSelectedComment: React.FC = () => {
  const [comment, setComment] = useState<LegacyComment | null>(null);
  const { setItemComments } = usePopup();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { login, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds, markItemUpvotedLocal } = useViewerSession();

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void fetchSingleComment(id).then((c) => {
      if (cancelled) return;
      setComment(c);
      setItemComments(c?.replies);
    });
    return () => {
      cancelled = true;
    };
  }, [id, setItemComments]);

  const handleVoteComment = async (commentId: string, isUpvote: boolean) => {
    if (!commentId) return;
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      markItemUpvotedLocal(commentId, isUpvote);
      setComment((prev) =>
        prev ? { ...prev, points: prev.points + (isUpvote ? 1 : -1) } : prev,
      );
      await voteComment(commentId, isUpvote, token);
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    void commentId;
    const prefix = pathPrefixForCategoryKey(comment?.category ?? "Crypto");
    navigate(prefix);
  };

  const prefix = pathPrefixForCategoryKey(comment?.category ?? "Crypto");
  const isUpvoted = Boolean(comment?._id) && upvotedSubmissionIds.has(comment!._id);

  return (
    <div>
      <div className="default">
        <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
          <span className="comhead">
            <span style={{ fontSize: "10px", marginRight: "4px", marginLeft: "4px" }}>
              <img
                style={{
                  cursor: "pointer",
                  marginRight: "8px",
                  visibility: isUpvoted ? "hidden" : "visible",
                }}
                id={comment?._id ?? ""}
                onClick={() => void handleVoteComment(comment?._id ?? "", true)}
                src="/tpp.png"
                height="18"
                width="18"
                decoding="async"
                alt="Upvote"
                className="cnCommentUpVote"
              />
            </span>
            <Link
              id={`${comment?.author ?? ""}*`}
              className="cnComment"
              style={{ cursor: "pointer" }}
              to={`/user/${encodeURIComponent(comment?.author ?? "")}`}
            >
              {comment?.author ?? ""}
            </Link>{" "}
            <span
              className="age"
              title={comment?.createdAt}
              style={{ pointerEvents: "none", cursor: "default" }}
            >
              | {timeSince(comment?.createdAt)}
            </span>{" "}
            <span style={{ pointerEvents: "none", cursor: "default" }}>
              | {comment?.points ?? 0} points
            </span>{" "}
            {comment?.item ? (
              <span>
                <Link
                  className="cnContext"
                  style={{ cursor: "pointer" }}
                  to={itemThreadHref(prefix, String(comment.item))}
                  onClick={() =>
                    primeItemThreadNavigation(prefix, comment.category, String(comment.item))
                  }
                >
                  | context
                </Link>{" "}
              </span>
            ) : null}
            <ThreadModerationLink
              author={comment?.author}
              viewerName={username}
              anchorId={`${comment?._id ?? ""}[`}
              onClick={() => void handleDeleteComment(comment?._id ?? "")}
            />{" "}
            <a
              style={{
                visibility: isUpvoted ? "visible" : "hidden",
                pointerEvents: isUpvoted ? "auto" : "none",
                cursor: "pointer",
              }}
              id={`${comment?._id ?? ""}$`}
              className="cnCommentDownVote"
              onClick={() => void handleVoteComment(comment?._id ?? "", false)}
            >
              | unvote
            </a>
          </span>
        </div>
        <br />
        <div className="comment">
          <div className="commtext c00" style={{ marginLeft: "40px" }}>
            {comment?.comment ?? ""}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CryptoSelectedComment;
