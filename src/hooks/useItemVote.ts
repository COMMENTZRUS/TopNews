import { useCallback, useRef } from "react";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { apiFetch } from "../lib/apiClient";
import { invalidateAllCachedFeeds } from "../lib/feedPrefetch";

interface UseItemVoteOptions<T> {
  onOptimisticPoints: (itemId: string, delta: number) => void;
  onServerItem?: (itemId: string, updated: T) => void;
  onMutatingChange?: (delta: 1 | -1) => void;
}

/**
 * Shared item upvote / unvote hook with per-item in-flight lock, optimistic updates,
 * automatic rollback on failure, and feed cache invalidation.
 */
export function useItemVote<T extends { points?: number }>({
  onOptimisticPoints,
  onServerItem,
  onMutatingChange,
}: UseItemVoteOptions<T>) {
  const { login, authenticated, getAccessToken } = usePrivy();
  const { markItemUpvotedLocal } = useViewerSession();
  const pendingIdsRef = useRef<Set<string>>(new Set());

  const voteItem = useCallback(
    async (itemId: string, isUpvote: boolean) => {
      if (!itemId || pendingIdsRef.current.has(itemId)) return;
      if (!authenticated) {
        login();
        return;
      }
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }

      pendingIdsRef.current.add(itemId);
      onMutatingChange?.(1);
      const delta = isUpvote ? 1 : -1;
      markItemUpvotedLocal(itemId, isUpvote);
      onOptimisticPoints(itemId, delta);

      const endpoint = isUpvote ? "upVote" : "downVote";
      try {
        const response = await apiFetch(`/items/${endpoint}/${encodeURIComponent(itemId)}`, {
          method: "PUT",
          token,
          json: {},
        });
        if (!response.ok) throw new Error(`Vote request failed (${response.status})`);
        const updated = (await response.json().catch(() => null)) as T | null;
        if (updated && onServerItem) {
          onServerItem(itemId, updated);
        }
        invalidateAllCachedFeeds();
      } catch (error) {
        console.error("Vote error:", error);
        markItemUpvotedLocal(itemId, !isUpvote);
        onOptimisticPoints(itemId, -delta);
      } finally {
        pendingIdsRef.current.delete(itemId);
        onMutatingChange?.(-1);
      }
    },
    [
      authenticated,
      getAccessToken,
      login,
      markItemUpvotedLocal,
      onMutatingChange,
      onOptimisticPoints,
      onServerItem,
    ],
  );

  return { voteItem };
}
