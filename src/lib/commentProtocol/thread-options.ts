export type ThreadSort = "reputation" | "newest" | "verified_human_first" | "controversial";
export type ThreadFilter = "all" | "verified_human" | "high_reputation" | "staked_claims";

export const THREAD_SORT_OPTIONS: { value: ThreadSort; label: string }[] = [
  { value: "reputation", label: "Best" },
  { value: "verified_human_first", label: "Verified humans" },
  { value: "newest", label: "Newest" },
  { value: "controversial", label: "Controversial" },
];
