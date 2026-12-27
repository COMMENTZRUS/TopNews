import { useCallback, useRef } from "react";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import {
  isPrivateHeadlineBoard,
  voteComment as voteProtocolComment,
  votePrivateBoardComment,
} from "../lib/commentProtocol/adapter";
import { isValidCommentId } from "../lib/commentProtocol/constants";

interface UseCommentVoteOptions {
  onAdjustPoints: (commentId: string, delta: number) => void;
  categoryKey?: string | null;
  pathPrefix?: string | null;
}

export interface HandleVoteCommentOptions {
  category?: string | null;
  pathPrefix?: string | null;
  isReply?: boolean;
}

/**
 * Shared comment/reply voting hook with:
 * - per-comment in-flight lock (prevents double-click double-mutation),
 * - guard skipping non-private `isLegacy` Postgres comments (which Comment Protocol cannot vote on),
 * - private `a-rich-mans-news` board routing directly to `TopNews-API` (zero Comment Protocol calls),
 * - optimistic `upvotedSubmissionIds` + points update with full rollback on error.
 */
export function useCommentVote({
  onAdjustPoints,
  categoryKey,
  pathPrefix,
}: UseCommentVoteOptions) {
  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { markCommentUpvotedLocal } = useViewerSession();
  const pendingIdsRef = useRef<Set<string>>(new Set());

  const handleVoteComment = useCallback(
    async (
      commentId: string,
      isUpvote: boolean,
      isLegacy = false,
      cid?: string,
      opts?: HandleVoteCommentOptions,
    ) => {
      const cleanId = typeof commentId === "string" ? commentId.trim() : "";
      const isPrivateBoard = isPrivateHeadlineBoard(
        opts?.category ?? categoryKey,
        opts?.pathPrefix ?? pathPrefix,
      );
      // M2: Acquire synchronous ref lock before any await to prevent double-vote races.
      // H-V3-1: Allow private `a-rich-mans-news` legacy comments/replies while skipping non-private legacy records.
      if (
        !isValidCommentId(cleanId) ||
        (isLegacy && !isPrivateBoard) ||
        pendingIdsRef.current.has(cleanId)
      ) {
        return;
      }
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

        if (isPrivateBoard) {
          await votePrivateBoardComment(cleanId, isUpvote, token, {
            isReply: Boolean(opts?.isReply),
          });
        } else {
          await voteProtocolComment(cleanId, isUpvote, token, {
            cid,
            ownerId: user?.id ?? null,
            getAccessToken,
          });
        }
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
    [
      authenticated,
      categoryKey,
      getAccessToken,
      login,
      markCommentUpvotedLocal,
      onAdjustPoints,
      pathPrefix,
      user?.id,
    ],
  );

  return { handleVoteComment };
}
