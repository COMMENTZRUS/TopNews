import { useCallback, useRef } from "react";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { voteComment as voteProtocolComment } from "../lib/commentProtocol/adapter";
import { isValidCommentId } from "../lib/commentProtocol/constants";

interface UseCommentVoteOptions {
  onAdjustPoints: (commentId: string, delta: number) => void;
}

/**
 * Shared comment/reply voting hook with:
 * - per-comment in-flight lock (prevents double-click double-mutation),
 * - guard skipping `isLegacy` Postgres comments (which Comment Protocol cannot vote on),
 * - optimistic `upvotedSubmissionIds` + points update with full rollback on error.
 */
export function useCommentVote({ onAdjustPoints }: UseCommentVoteOptions) {
  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { markCommentUpvotedLocal } = useViewerSession();
  const pendingIdsRef = useRef<Set<string>>(new Set());

  const handleVoteComment = useCallback(
    async (commentId: string, isUpvote: boolean, isLegacy = false, cid?: string) => {
      if (!isValidCommentId(commentId) || isLegacy || pendingIdsRef.current.has(commentId)) return;
      if (!authenticated) {
        login();
        return;
      }
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }

      pendingIdsRef.current.add(commentId);
      const delta = isUpvote ? 1 : -1;
      markCommentUpvotedLocal(commentId, isUpvote);
      onAdjustPoints(commentId, delta);

      try {
        await voteProtocolComment(commentId, isUpvote, token, {
          cid,
          ownerId: user?.id ?? null,
          getAccessToken,
        });
      } catch (error) {
        console.error("Error voting on comment:", error);
        markCommentUpvotedLocal(commentId, !isUpvote);
        onAdjustPoints(commentId, -delta);
      } finally {
        pendingIdsRef.current.delete(commentId);
      }
    },
    [authenticated, getAccessToken, login, markCommentUpvotedLocal, onAdjustPoints, user?.id],
  );

  return { handleVoteComment };
}
