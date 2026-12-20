export const PROTOCOL_NAME = "comment-protocol";
export const COMMENT_SCHEMA = "comment.v1";
export const SIGNATURE_DOMAIN = "COMMENT_PROTOCOL_COMMENT_V1";
export const MAX_BODY_LENGTH = 4000;
export const TOPNEWS_APP_ID = "topnews";

export type CommentTargetType =
  | "url"
  | "domain"
  | "solana_account"
  | "token_mint"
  | "nft_mint"
  | "transaction"
  | "dao_proposal"
  | "app_thread";

export type CommentTarget = {
  type: CommentTargetType;
  id: string;
};

export type BodyFormat = "plain_text" | "markdown" | "limited_markdown";

export type CanonicalCommentV1 = {
  protocol: typeof PROTOCOL_NAME;
  schema: typeof COMMENT_SCHEMA;
  author: string;
  target: CommentTarget;
  target_hash: string;
  parent: string | null;
  body: string;
  body_format: BodyFormat;
  created_at: string;
  nonce: string;
  client: string;
  signature: string;
};

export type ProtocolCommentNode = {
  id: string;
  authorWallet: string;
  authorUsername?: string | null;
  parentId: string | null;
  body: string;
  cid: string;
  score: number;
  upvotes: number;
  downvotes: number;
  commitmentStatus: string;
  authorHumanityTier?: number;
  authorReputation?: number;
  verifiedOnChain?: boolean;
  onChainBatchId?: string | null;
  commitTxSignature?: string | null;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  createdAt: string;
  targetId?: string;
  replies: ProtocolCommentNode[];
};

export type EarnedEmojiBadge = {
  id: string;
  emoji: string;
  name: string;
  description?: string;
};

export type LegacyComment = {
  _id: string;
  author: string;
  comment: string;
  createdAt: string;
  points: number;
  replies: string[];
  /** Pre-fetched nested replies from `fetchThread()` so UI avoids N+1 per-reply HTTP fetches. */
  replyNodes?: LegacyComment[];
  item: string;
  category: string;
  /** Canonical Comment Protocol CID (used to derive `comment_cid_hash` for Option 3 signed votes). */
  cid?: string;
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  /** Solana Memo commitment transaction signature (links trust badge to Solscan). */
  commitTxSignature?: string | null;
  authorReputation?: number;
  /** TopNews Reputation Wallet balance in USDC ($1 = +1 vote in comment ranking). */
  reputationUsdc?: number;
  /** True when the author has verified Original Sixty Nine NFT ownership. */
  og69Verified?: boolean;
  /** True when the author completed Humanity Protocol hand scan verification. */
  humanityVerified?: boolean;
  /** Earned commenter emoji badges shown after the author's name on comments. */
  authorBadges?: EarnedEmojiBadge[];
  /** Consecutive-day TopNews posting/commenting streak. */
  streakDays?: number;
  authorWallet?: string;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  /** True when loaded from the legacy TopNews Postgres comments table. */
  isLegacy?: boolean;
};

export function getCommentProtocolApiBase(): string {
  const fromEnv = import.meta.env.VITE_COMMENT_PROTOCOL_API_URL;
  const trimmed = typeof fromEnv === "string" ? fromEnv.trim().replace(/\/$/, "") : "";
  if (typeof window !== "undefined") {
    // Always route default commentprotocol.com calls through the same-origin proxy
    // (/api/comment-protocol) so cross-origin CORS headers cannot block comment reads/writes.
    if (!trimmed || /^https?:\/\/(www\.)?commentprotocol\.com$/i.test(trimmed)) {
      return "/api/comment-protocol";
    }
    return trimmed;
  }
  return trimmed || "https://www.commentprotocol.com";
}

export class CommentProtocolClient {
  constructor(
    private readonly baseUrl: string = getCommentProtocolApiBase(),
    private readonly defaultAppId = TOPNEWS_APP_ID,
  ) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, "")}${path}`;
  }

  async fetchThread(
    targetHash: string,
    appId = this.defaultAppId,
    opts?: { sort?: string; filter?: string },
  ): Promise<ProtocolCommentNode[]> {
    const params = new URLSearchParams({ appId });
    if (opts?.sort) params.set("sort", opts.sort);
    if (opts?.filter) params.set("filter", opts.filter);
    const res = await fetch(
      this.url(`/api/v1/thread/${encodeURIComponent(targetHash)}?${params}`),
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Thread fetch failed (${res.status})`);
    const data = (await res.json()) as { comments?: ProtocolCommentNode[] };
    return data.comments ?? [];
  }

  async fetchComment(commentId: string): Promise<ProtocolCommentNode> {
    const res = await fetch(this.url(`/api/v1/comment/${encodeURIComponent(commentId)}`));
    if (!res.ok) throw new Error(`Comment fetch failed (${res.status})`);
    return (await res.json()) as ProtocolCommentNode;
  }

  async postComment(input: {
    comment: CanonicalCommentV1;
    appId?: string;
    parentId?: string | null;
    accessToken?: string | null;
  }): Promise<{ id: string; cid: string; targetHash: string }> {
    const res = await fetch(this.url("/api/v1/comments"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {}),
      },
      body: JSON.stringify({
        appId: input.appId ?? this.defaultAppId,
        comment: input.comment,
        ...(input.parentId ? { parentId: input.parentId } : {}),
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(err?.error ?? `Comment post failed (${res.status})`);
    }
    return (await res.json()) as { id: string; cid: string; targetHash: string };
  }

  async voteComment(
    commentId: string,
    voteType: "up" | "down",
    accessToken: string,
    signedVote?: Record<string, unknown>,
  ): Promise<void> {
    const res = await fetch(this.url(`/api/v1/comment/${encodeURIComponent(commentId)}/vote`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        voteType,
        ...(signedVote ? { signedVote } : {}),
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      const error = new Error(err?.error ?? `Vote failed (${res.status})`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
  }

  async fetchRecentComments(input: {
    category?: string;
    page?: number;
    limit?: number;
  }): Promise<LegacyComment[]> {
    const params = new URLSearchParams();
    if (input.category) params.set("category", input.category);
    if (input.page != null) params.set("page", String(input.page));
    if (input.limit != null) params.set("limit", String(input.limit));
    const res = await fetch(
      this.url(`/api/v1/apps/${this.defaultAppId}/comments/recent?${params}`),
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Recent comments fetch failed (${res.status})`);
    const data = (await res.json()) as { comments?: LegacyComment[] };
    return data.comments ?? [];
  }
}

export function extractItemIdFromTargetId(targetId?: string): string {
  if (!targetId) return "";
  const match = /\/item\/([^/?#]+)/i.exec(targetId);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

export function protocolNodeToLegacyComment(
  n: ProtocolCommentNode,
  category?: string,
  itemId = "",
): LegacyComment {
  const cat = category ?? n.categoryTag ?? "Crypto";
  const resolvedItem = itemId || extractItemIdFromTargetId(n.targetId);
  const childNodes = Array.isArray(n.replies)
    ? n.replies.map((r) => protocolNodeToLegacyComment(r, cat, resolvedItem))
    : [];
  return {
    _id: n.id,
    author: n.authorUsername ?? n.authorWallet.slice(0, 8),
    comment: n.body,
    createdAt: n.createdAt,
    points: n.score,
    replies: childNodes.map((r) => r._id),
    replyNodes: childNodes,
    item: resolvedItem,
    category: cat,
    cid: n.cid,
    commitmentStatus: n.commitmentStatus,
    verifiedOnChain: n.verifiedOnChain,
    humanityTier: n.authorHumanityTier,
    onChainBatchId: n.onChainBatchId,
    commitTxSignature: n.commitTxSignature ?? null,
    authorReputation: n.authorReputation,
    authorWallet: n.authorWallet,
    categoryTag: n.categoryTag,
    hasActiveStake: n.hasActiveStake,
    commentKind: n.commentKind,
  };
}

export function flattenProtocolRoots(
  nodes: ProtocolCommentNode[],
  category?: string,
  itemId = "",
): LegacyComment[] {
  return nodes.map((n) => protocolNodeToLegacyComment(n, category, itemId));
}
