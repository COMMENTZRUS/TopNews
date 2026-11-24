import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePopup } from "../../assets/providers/popupContext";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { fetchSingleComment, voteComment, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { timeSince } from "../../lib/safeUrl";

const CryptoSelectedReply1: React.FC = () => {
  const [reply, setReply] = useState<LegacyComment | null>(null);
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
      setReply(c);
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
      setReply((prev) =>
        prev ? { ...prev, points: prev.points + (isUpvote ? 1 : -1) } : prev,
      );
      await voteComment(commentId, isUpvote, token);
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    void commentId;
    const prefix = pathPrefixForCategoryKey(reply?.category ?? "Crypto");
    navigate(prefix);
  };

  const isUpvoted = Boolean(reply?._id) && upvotedSubmissionIds.has(reply!._id);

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
                id={reply?._id ?? ""}
                onClick={() => void handleVoteComment(reply?._id ?? "", true)}
                src="/tpp.png"
                height="18"
                width="18"
                decoding="async"
                alt="Upvote"
                className="cnCommentUpVote"
              />
            </span>
            <Link
              id={`${reply?.author ?? ""}*`}
              className="cnComment"
              style={{ cursor: "pointer" }}
              to={`/user/${encodeURIComponent(reply?.author ?? "")}`}
            >
              {reply?.author ?? ""}
            </Link>{" "}
            <span
              className="age"
              title={reply?.createdAt}
              style={{ pointerEvents: "none", cursor: "default" }}
            >
              | {timeSince(reply?.createdAt)}
            </span>{" "}
            <span style={{ pointerEvents: "none", cursor: "default" }}>
              | {reply?.points ?? 0} points
            </span>{" "}
            <ThreadModerationLink
              author={reply?.author}
              viewerName={username}
              anchorId={`${reply?._id ?? ""}[`}
              onClick={() => void handleDeleteComment(reply?._id ?? "")}
            />{" "}
            <a
              style={{
                visibility: isUpvoted ? "visible" : "hidden",
                pointerEvents: isUpvoted ? "auto" : "none",
                cursor: "pointer",
              }}
              id={`${reply?._id ?? ""}$`}
              className="cnCommentDownVote"
              onClick={() => void handleVoteComment(reply?._id ?? "", false)}
            >
              | unvote
            </a>
          </span>
        </div>
        <br />
        <div className="comment">
          <div className="commtext c00" style={{ marginLeft: "40px" }}>
            {reply?.comment ?? ""}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CryptoSelectedReply1;
