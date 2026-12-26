import { useCallback, useRef } from "react";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { apiFetch } from "../lib/apiClient";
import { pathPrefixForCategoryKey } from "../lib/categoryInstances";
import { voteHeadlineComment } from "../lib/commentProtocol/adapter";
import { invalidateAllCachedFeeds } from "../lib/feedPrefetch";

interface UseItemVoteOptions<T> {
  pathPrefix?: string;
  onOptimisticPoints: (itemId: string, delta: number) => void;
  onServerItem?: (itemId: string, updated: T) => void;
  onMutatingChange?: (delta: 1 | -1) => void;
}

/**
 * Shared item upvote / unvote hook with per-item in-flight lock, optimistic updates,
 * automatic rollback on failure, feed cache invalidation, and non-blocking signed
 * Comment Protocol `vote.v1` mirroring for ZK-verified daily board tallies.
 */
export function useItemVote<
  T extends {
    points?: number;
    category?: string;
    author?: string;
    protocolCommentId?: string | null;
    protocolCommentCid?: string | null;
  },
>({
  pathPrefix,
  onOptimisticPoints,
  onServerItem,
  onMutatingChange,
}: UseItemVoteOptions<T>) {
  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { markItemUpvotedLocal } = useViewerSession();
  const pendingIdsRef = useRef<Set<string>>(new Set());

  const voteItem = useCallback(
    async (itemId: string, isUpvote: boolean) => {
      if (!itemId || pendingIdsRef.current.has(itemId)) return;
      if (!authenticated) {
        login();
        return;
      }

      // M-V3-10: Acquire synchronous per-item ref lock before any await to prevent double-vote races.
      pendingIdsRef.current.add(itemId);
      const delta = isUpvote ? 1 : -1;
      let appliedOptimistic = false;
      let incrementedMutating = false;

      const endpoint = isUpvote ? "upVote" : "downVote";
      try {
        const token = await getAccessToken();
        if (!token) {
          login();
          return;
        }

        onMutatingChange?.(1);
        incrementedMutating = true;
        markItemUpvotedLocal(itemId, isUpvote);
        onOptimisticPoints(itemId, delta);
        appliedOptimistic = true;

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

        // M-9 / L-13: Prefer server-authoritative item.category over current route pathPrefix,
        // defaulting legacy items with null category to "/crypto".
        const serverCategory =
          typeof updated?.category === "string" ? updated.category.trim() : "";
        const resolvedPathPrefix =
          (serverCategory ? pathPrefixForCategoryKey(serverCategory) : "") ||
          pathPrefix ||
          "/crypto";
        if (resolvedPathPrefix) {
          void voteHeadlineComment({
            itemId,
            pathPrefix: resolvedPathPrefix,
            categoryKey: serverCategory || null,
            isUpvote,
            accessToken: token,
            ownerId: user?.id ?? null,
            protocolCommentId: updated?.protocolCommentId ?? null,
            protocolCommentCid: updated?.protocolCommentCid ?? null,
            expectedAuthorUsername: updated?.author ?? null,
            getAccessToken,
          });
        }
      } catch (error) {
        console.error("Vote error:", error);
        if (appliedOptimistic) {
          markItemUpvotedLocal(itemId, !isUpvote);
          onOptimisticPoints(itemId, -delta);
        }
      } finally {
        pendingIdsRef.current.delete(itemId);
        if (incrementedMutating) {
          onMutatingChange?.(-1);
        }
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
      pathPrefix,
      user?.id,
    ],
  );

  return { voteItem };
}
