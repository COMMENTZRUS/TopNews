export type ThreadSort = "reputation" | "newest" | "verified_human_first" | "controversial";
export type ThreadFilter = "all" | "verified_human" | "high_reputation" | "staked_claims";

export const THREAD_SORT_OPTIONS: { value: ThreadSort; label: string }[] = [
  { value: "reputation", label: "Best" },
  { value: "verified_human_first", label: "Verified humans" },
  { value: "newest", label: "Newest" },
  { value: "controversial", label: "Controversial" },
];

export function protocolNodeToLegacyComment(
  n: import("./constants").ProtocolCommentNode,
  item: string,
  category: string,
): import("./constants").LegacyComment {
  return {
    _id: n.id,
    author: n.authorUsername ?? n.authorWallet.slice(0, 8),
    authorWallet: n.authorWallet,
    comment: n.body,
    createdAt: n.createdAt,
    points: n.score,
    replies: n.replies.map((r) => r.id),
    item,
    category,
    commitmentStatus: n.commitmentStatus,
    verifiedOnChain: n.verifiedOnChain,
    humanityTier: n.authorHumanityTier,
    onChainBatchId: n.onChainBatchId,
    authorReputation: n.authorReputation,
  };
}
