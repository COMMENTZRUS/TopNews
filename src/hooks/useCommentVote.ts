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
      const cleanId = typeof commentId === "string" ? commentId.trim() : "";
      // M2: Acquire synchronous ref lock before any await to prevent double-vote races.
      if (!isValidCommentId(cleanId) || isLegacy || pendingIdsRef.current.has(cleanId)) return;
      if (!authenticated) {
        login();
        return;
      }

      pendingIdsRef.current.add(cleanId);
      const delta = isUpvote ? 1 : -1;
      let appliedOptimistic = false;

      try {
        const token = await getAccessToken();
        if (!token) {
          login();
          return;
        }

        markCommentUpvotedLocal(cleanId, isUpvote);
        onAdjustPoints(cleanId, delta);
        appliedOptimistic = true;

        await voteProtocolComment(cleanId, isUpvote, token, {
          cid,
          ownerId: user?.id ?? null,
          getAccessToken,
        });
      } catch (error) {
        console.error("Error voting on comment:", error);
        if (appliedOptimistic) {
          markCommentUpvotedLocal(cleanId, !isUpvote);
          onAdjustPoints(cleanId, -delta);
        }
      } finally {
        pendingIdsRef.current.delete(cleanId);
      }
    },
    [authenticated, getAccessToken, login, markCommentUpvotedLocal, onAdjustPoints, user?.id],
  );

  return { handleVoteComment };
}
