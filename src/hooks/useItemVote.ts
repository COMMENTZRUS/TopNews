import { useCallback, useRef } from "react";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { apiFetch } from "../lib/apiClient";
import { pathPrefixForCategoryKey } from "../lib/categoryInstances";
import { isGatedRichMansCategoryOrPath } from "../lib/gatedBoard";
import { invalidateAllCachedFeeds, invalidateCachedItem } from "../lib/feedPrefetch";

export interface ItemVoteAnchor {
  protocolCommentId?: string | null;
  protocolCommentCid?: string | null;
}

interface UseItemVoteOptions<T> {
  pathPrefix?: string;
  onOptimisticPoints: (itemId: string, delta: number) => void;
  onServerItem?: (itemId: string, updated: T) => void;
  onMutatingChange?: (delta: 1 | -1) => void;
}

/**
 * Shared item upvote / unvote hook with per-item synchronous in-flight lock, optimistic updates,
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
    async (itemId: string, isUpvote: boolean, anchor?: ItemVoteAnchor) => {
      if (!itemId || pendingIdsRef.current.has(itemId)) return;
      if (!authenticated) {
        login();
        return;
      }

      // M-3 / M-V3-10: Acquire synchronous per-item ref lock before any await to prevent double-vote races.
      pendingIdsRef.current.add(itemId);
      const delta = isUpvote ? 1 : -1;
      let appliedOptimistic = false;
      let incrementedMutating = false;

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

        const endpoint = isUpvote ? "upVote" : "downVote";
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
        invalidateCachedItem(itemId);

        // M-9 / L-13: Prefer server-authoritative item.category over current route pathPrefix,
        // defaulting legacy items with null category to "/crypto", and strictly skip private OG69 boards (C-1).
        const serverCategory =
          typeof updated?.category === "string" ? updated.category.trim() : "";
        const resolvedPathPrefix =
          (serverCategory ? pathPrefixForCategoryKey(serverCategory) : "") ||
          pathPrefix ||
          "/crypto";

        if (
          resolvedPathPrefix &&
          !isGatedRichMansCategoryOrPath(serverCategory, resolvedPathPrefix) &&
          !isGatedRichMansCategoryOrPath(null, pathPrefix)
        ) {
          const serverId =
            typeof updated?.protocolCommentId === "string"
              ? updated.protocolCommentId.trim()
              : "";
          const serverCid =
            typeof updated?.protocolCommentCid === "string"
              ? updated.protocolCommentCid.trim()
              : "";
          const callerId =
            typeof anchor?.protocolCommentId === "string"
              ? anchor.protocolCommentId.trim()
              : "";
          const callerCid =
            typeof anchor?.protocolCommentCid === "string"
              ? anchor.protocolCommentCid.trim()
              : "";

          const protocolCommentId =
            serverId && serverCid ? serverId : callerId && callerCid ? callerId : null;
          const protocolCommentCid =
            serverId && serverCid ? serverCid : callerId && callerCid ? callerCid : null;

          void import("../lib/commentProtocol/adapter")
            .then(({ voteHeadlineComment }) =>
              voteHeadlineComment({
                itemId,
                pathPrefix: resolvedPathPrefix,
                categoryKey: serverCategory || null,
                isUpvote,
                accessToken: token,
                ownerId: user?.id ?? null,
                protocolCommentId,
                protocolCommentCid,
                expectedAuthorUsername: updated?.author ?? null,
                getAccessToken,
              }),
            )
            .catch(() => {
              /* non-blocking protocol mirror */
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
