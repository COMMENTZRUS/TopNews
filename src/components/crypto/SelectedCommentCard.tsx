import React from "react";
import { Link } from "react-router-dom";
import { useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import type { LegacyComment } from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { timeSince } from "../../lib/safeUrl";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommenterEmojiBadges } from "../commentProtocol/CommenterEmojiBadges";
import { HumanityVerifiedBadge } from "../commentProtocol/HumanityVerifiedBadge";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";

export const SelectedCommentCard: React.FC<{
  comment: LegacyComment | null;
  loading?: boolean;
  showContextLink?: boolean;
  onAdjustPoints: (delta: number) => void;
}> = ({ comment, loading = false, showContextLink = true, onAdjustPoints }) => {
  const { upvotedSubmissionIds } = useViewerSession();
  const { handleVoteComment } = useCommentVote({
    onAdjustPoints: (_id, delta) => onAdjustPoints(delta),
  });

  if (loading && !comment) {
    return <div style={{ fontSize: 12, color: "#666", padding: "6px 0" }}>Loading comment...</div>;
  }

  if (!comment) {
    return <div style={{ fontSize: 12, color: "#666", padding: "6px 0" }}>Comment not found.</div>;
  }

  const prefix = pathPrefixForCategoryKey(comment.category || "Crypto");
  const isUpvoted = !comment.isLegacy && upvotedSubmissionIds.has(comment._id);
  const itemId = String(comment.item ?? "").trim();

  return (
    <div className="default">
      <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
        <span className="comhead">
          {!comment.isLegacy ? (
            <span style={{ fontSize: "10px", marginRight: "4px", marginLeft: "4px" }}>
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
                decoding="async"
                alt="Upvote"
                className="cnCommentUpVote"
              />
            </span>
          ) : null}
          {comment.author ? (
            <Link
              id={`${comment.author}*`}
              className="cnComment"
              style={{ cursor: "pointer" }}
              to={`/user/${encodeURIComponent(comment.author)}`}
              onClick={() => localStorage.setItem("SelectedUser", comment.author)}
            >
              {comment.author}
            </Link>
          ) : (
            <span>anon</span>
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
          {showContextLink && itemId ? (
            <span>
              <Link
                className="cnContext"
                style={{ cursor: "pointer" }}
                to={itemThreadHref(prefix, itemId)}
                onClick={() => primeItemThreadNavigation(prefix, comment.category, itemId)}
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
      </div>
    </div>
  );
};

export default SelectedCommentCard;
