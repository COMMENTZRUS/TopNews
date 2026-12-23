import React, { useCallback } from "react";
import { useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import type { LegacyComment } from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { CommentHeader } from "../commentProtocol/CommentHeader";

export const SelectedCommentCard: React.FC<{
  comment: LegacyComment | null;
  loading?: boolean;
  showContextLink?: boolean;
  onAdjustPoints: (delta: number) => void;
}> = ({ comment, loading = false, showContextLink = true, onAdjustPoints }) => {
  const { upvotedSubmissionIds } = useViewerSession();
  const handleAdjustPoints = useCallback(
    (_id: string, delta: number) => {
      onAdjustPoints(delta);
    },
    [onAdjustPoints],
  );
  const { handleVoteComment } = useCommentVote({
    onAdjustPoints: handleAdjustPoints,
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
        <CommentHeader
          comment={comment}
          isUpvoted={isUpvoted}
          onVote={handleVoteComment}
          voteClassVariant="comment"
          authorLinkClassName="cnComment"
          contextLink={
            showContextLink && itemId
              ? {
                  to: itemThreadHref(prefix, itemId),
                  onClick: () => primeItemThreadNavigation(prefix, comment.category, itemId),
                }
              : null
          }
        />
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
