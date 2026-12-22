export const PROTOCOL_NAME = "comment-protocol";
export const COMMENT_SCHEMA = "comment.v1";
export const SIGNATURE_DOMAIN = "COMMENT_PROTOCOL_COMMENT_V1";
export const MAX_BODY_LENGTH = 4000;
export const TOPNEWS_APP_ID = "topnews";

/** Deterministic 64-char lowercase hex content-addressed commentId (`sha256(canonicalJson)`). */
export const CONTENT_ADDRESSED_COMMENT_ID_RE = /^[a-f0-9]{64}$/;
/** Accepts both 64-char content-addressed hex IDs and legacy CUIDs / Mongo ObjectIds. */
export const VALID_COMMENT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
/** Valid Arweave transaction IDs are 43-char URL-safe base64 strings. */
export const ARWEAVE_TX_ID_RE = /^[A-Za-z0-9_-]{43}$/;

export function isContentAddressedCommentId(id?: string | null): boolean {
  return typeof id === "string" && CONTENT_ADDRESSED_COMMENT_ID_RE.test(id.trim());
}

export function isValidCommentId(id?: string | null): boolean {
  if (typeof id !== "string") return false;
  const trimmed = id.trim();
  return CONTENT_ADDRESSED_COMMENT_ID_RE.test(trimmed) || VALID_COMMENT_ID_RE.test(trimmed);
}

export function safeArweaveUrl(
  arweaveTxId?: string | null,
  arweaveUrl?: string | null,
): string | null {
  const cleanId = typeof arweaveTxId === "string" ? arweaveTxId.trim() : "";
  if (cleanId && ARWEAVE_TX_ID_RE.test(cleanId)) {
    return `https://arweave.net/${encodeURIComponent(cleanId)}`;
  }
  const cleanUrl = typeof arweaveUrl === "string" ? arweaveUrl.trim() : "";
  if (cleanUrl) {
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol === "https:" && parsed.hostname === "arweave.net") {
        return parsed.toString();
      }
    } catch {
      /* ignore invalid URL */
    }
  }
  return null;
}

export type LocalVerificationResult = {
  status: "verified" | "tampered" | "legacy";
  sigValid: boolean | null;
  merkleValid: boolean | null;
  contentAddressed: boolean;
  summary: string;
};

export type CommentSource = "api" | "solana_force_include" | string;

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
  appId?: string;
  targetHash?: string;
  targetType?: string;
  targetId?: string;
  authorWallet: string;
  authorUsername?: string | null;
  parentId: string | null;
  body: string;
  bodyFormat?: string;
  cid: string;
  cidHash?: string;
  signature?: string;
  nonce?: string;
  client?: string;
  signedCreatedAt?: string;
  contentAddressed?: boolean;
  score: number;
  upvotes: number;
  downvotes: number;
  commitmentStatus: string;
  authorHumanityTier?: number;
  authorReputation?: number;
  verifiedOnChain?: boolean;
  onChainBatchId?: string | null;
  commitTxSignature?: string | null;
  leafIndex?: number | null;
  leafHash?: string | null;
  merkleRoot?: string | null;
  merkleProof?: string[] | null;
  arweaveTxId?: string | null;
  arweaveUrl?: string | null;
  source?: CommentSource;
  forceIncludeTxSig?: string | null;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  createdAt: string;
  replies: ProtocolCommentNode[];
};

export type ProtocolCommentProof = {
  commentId: string;
  contentAddressed?: boolean;
  cid: string;
  cidHash?: string;
  verified: boolean;
  origin?: string;
  source?: CommentSource;
  forceIncludeTxSig?: string | null;
  batchId?: string | null;
  batchDbId?: string | null;
  treeId?: string | null;
  leafIndex?: number | null;
  leafHash?: string | null;
  merkleRoot?: string | null;
  merkleProof?: string[];
  solanaTx?: string | null;
  commitTxSignature?: string | null;
  solanaRecord?: string | null;
  manifestCid?: string | null;
  arweaveTxId?: string | null;
  arweaveUrl?: string | null;
  commitmentStatus?: string;
  signature?: string;
  nonce?: string;
  client?: string;
  signedCreatedAt?: string;
  targetHash?: string;
  object?: CanonicalCommentV1 | null;
};

export type ForceIncludePrepareResponse = {
  kind: "comment" | "vote";
  memoProgramId: string;
  inboxAddress: string;
  memoText: string;
  memoBytes: number;
  commentId?: string;
  arweaveTxId?: string | null;
  cid?: string | null;
  unsignedTxBase64?: string | null;
};

export type ForceIncludeIngestResponse = {
  ok: boolean;
  ingestedComments: string[];
  ingestedVotes: string[];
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
  parentId?: string | null;
  /** Canonical Comment Protocol CID (used to derive `comment_cid_hash` for Option 3 signed votes). */
  cid?: string;
  cidHash?: string;
  targetHash?: string;
  signature?: string;
  nonce?: string;
  client?: string;
  signedCreatedAt?: string;
  contentAddressed?: boolean;
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  /** Solana Memo commitment transaction signature (links trust badge to Solscan). */
  commitTxSignature?: string | null;
  leafIndex?: number | null;
  leafHash?: string | null;
  merkleRoot?: string | null;
  merkleProof?: string[] | null;
  arweaveTxId?: string | null;
  arweaveUrl?: string | null;
  source?: CommentSource;
  forceIncludeTxSig?: string | null;
  /** Browser-side Ed25519 + RFC-6962 Merkle verification result. */
  localVerification?: LocalVerificationResult;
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

export const CUSTOM_INDEXER_STORAGE_KEY = "cp_custom_indexer_origin_v1";

export function loadCustomIndexerOrigin(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(CUSTOM_INDEXER_STORAGE_KEY);
    if (!val || !val.trim()) return null;
    const parsed = new URL(val.trim());
    const isLocal =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocal) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function saveCustomIndexerOrigin(origin: string | null): string | null {
  if (typeof window === "undefined") return null;
  if (!origin || !origin.trim()) {
    window.localStorage.removeItem(CUSTOM_INDEXER_STORAGE_KEY);
    return null;
  }
  const parsed = new URL(origin.trim());
  const isLocal =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocal) {
    throw new Error("Indexer URL must use https:// (or http://localhost for local nodes).");
  }
  const clean = parsed.origin;
  window.localStorage.setItem(CUSTOM_INDEXER_STORAGE_KEY, clean);
  return clean;
}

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

  /**
   * Read-only endpoints (`/api/v1/thread/:targetHash`, `/api/v1/comment/:commentId`,
   * `/api/v1/comment/:commentId/proof`) respect the optional user-configured
   * self-hosted community indexer override.
   */
  private readUrl(path: string): string {
    const customOrigin = loadCustomIndexerOrigin();
    if (customOrigin) {
      return `${customOrigin.replace(/\/$/, "")}${path}`;
    }
    return this.url(path);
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
      this.readUrl(`/api/v1/thread/${encodeURIComponent(targetHash)}?${params}`),
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Thread fetch failed (${res.status})`);
    const data = (await res.json()) as { comments?: ProtocolCommentNode[] };
    return data.comments ?? [];
  }

  async fetchComment(commentId: string): Promise<ProtocolCommentNode> {
    if (!isValidCommentId(commentId)) {
      throw new Error("Invalid commentId");
    }
    const res = await fetch(
      this.readUrl(`/api/v1/comment/${encodeURIComponent(commentId.trim())}`),
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Comment fetch failed (${res.status})`);
    return (await res.json()) as ProtocolCommentNode;
  }

  async fetchCommentProof(commentId: string): Promise<ProtocolCommentProof> {
    if (!isValidCommentId(commentId)) {
      throw new Error("Invalid commentId");
    }
    const res = await fetch(
      this.readUrl(`/api/v1/comment/${encodeURIComponent(commentId.trim())}/proof`),
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(`Comment proof fetch failed (${res.status})`);
    return (await res.json()) as ProtocolCommentProof;
  }

  async postComment(input: {
    comment: CanonicalCommentV1;
    appId?: string;
    parentId?: string | null;
    accessToken?: string | null;
  }): Promise<{
    id: string;
    cid: string;
    cidHash?: string;
    targetHash: string;
    contentAddressed?: boolean;
    arweaveTxId?: string | null;
    arweaveUrl?: string | null;
    source?: CommentSource;
  }> {
    const cleanParentId =
      input.parentId && isValidCommentId(input.parentId) ? input.parentId.trim() : null;
    const res = await fetch(this.url("/api/v1/comments"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {}),
      },
      body: JSON.stringify({
        appId: input.appId ?? this.defaultAppId,
        comment: input.comment,
        ...(cleanParentId ? { parentId: cleanParentId } : {}),
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      const error = new Error(err?.error ?? `Comment post failed (${res.status})`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    return (await res.json()) as {
      id: string;
      cid: string;
      cidHash?: string;
      targetHash: string;
      contentAddressed?: boolean;
      arweaveTxId?: string | null;
      arweaveUrl?: string | null;
      source?: CommentSource;
    };
  }

  async prepareForceIncludeComment(input: {
    comment: CanonicalCommentV1;
    appId?: string;
    feePayer?: string | null;
  }): Promise<ForceIncludePrepareResponse> {
    const res = await fetch(this.url("/api/v1/force-include/prepare"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "comment",
        appId: input.appId ?? this.defaultAppId,
        comment: input.comment,
        ...(input.feePayer ? { feePayer: input.feePayer } : {}),
      }),
    });
    const data = (await res.json().catch(() => null)) as
      | (ForceIncludePrepareResponse & { error?: string })
      | null;
    if (!res.ok || !data?.memoText) {
      throw new Error(data?.error ?? `Force-include prepare failed (${res.status})`);
    }
    return data;
  }

  async ingestForceIncludeTx(txSignature: string): Promise<ForceIncludeIngestResponse> {
    const res = await fetch(this.url("/api/v1/force-include/ingest"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ txSignature: txSignature.trim() }),
    });
    const data = (await res.json().catch(() => null)) as
      | (Partial<ForceIncludeIngestResponse> & { error?: string })
      | null;
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error ?? `Force-include ingest failed (${res.status})`);
    }
    return {
      ok: true,
      ingestedComments: Array.isArray(data.ingestedComments) ? data.ingestedComments : [],
      ingestedVotes: Array.isArray(data.ingestedVotes) ? data.ingestedVotes : [],
    };
  }

  async voteComment(
    commentId: string,
    voteType: "up" | "down",
    accessToken: string,
    signedVote?: Record<string, unknown>,
  ): Promise<void> {
    if (!isValidCommentId(commentId)) {
      throw new Error("Invalid commentId");
    }
    const res = await fetch(
      this.url(`/api/v1/comment/${encodeURIComponent(commentId.trim())}/vote`),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          voteType,
          ...(signedVote ? { signedVote } : {}),
        }),
      },
    );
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
  const resolvedArweaveUrl = safeArweaveUrl(n.arweaveTxId, n.arweaveUrl);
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
    parentId: n.parentId ?? null,
    cid: n.cid,
    cidHash: n.cidHash,
    targetHash: n.targetHash,
    signature: n.signature,
    nonce: n.nonce,
    client: n.client,
    signedCreatedAt: n.signedCreatedAt,
    contentAddressed: n.contentAddressed ?? isContentAddressedCommentId(n.id),
    commitmentStatus: n.commitmentStatus,
    verifiedOnChain: n.verifiedOnChain,
    humanityTier: n.authorHumanityTier,
    onChainBatchId: n.onChainBatchId,
    commitTxSignature: n.commitTxSignature ?? null,
    leafIndex: n.leafIndex ?? null,
    leafHash: n.leafHash ?? null,
    merkleRoot: n.merkleRoot ?? null,
    merkleProof: Array.isArray(n.merkleProof) ? n.merkleProof : null,
    arweaveTxId: n.arweaveTxId ?? null,
    arweaveUrl: resolvedArweaveUrl,
    source: n.source,
    forceIncludeTxSig: n.forceIncludeTxSig ?? null,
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
