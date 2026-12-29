import {
  ARWEAVE_TX_ID_RE,
  COMMENT_SCHEMA,
  CONTENT_ADDRESSED_COMMENT_ID_RE,
  MAX_BODY_LENGTH,
  PROTOCOL_NAME,
  SIGNATURE_DOMAIN,
  TOPNEWS_APP_ID,
  buildSafeArweaveUrl,
  buildSafeSolscanTxUrl,
  headlineTargetUrl as sdkHeadlineTargetUrl,
  isContentAddressedCommentId,
  isValidArweaveTxId,
  isValidSolanaTxSig,
  itemIdFromTargetUrl,
  itemThreadTargetUrl as sdkItemThreadTargetUrl,
  validateCustomIndexerOrigin,
  type BodyFormat,
  type CanonicalCommentV1,
  type CommentProofResponse,
  type CommentTarget,
  type CommentTargetType,
  type IngestForceIncludeResponse,
  type LocalVerificationResult,
  type PrepareForceIncludeResponse,
  type ProtocolCommentNode as SdkProtocolCommentNode,
} from "@commentzrus/protocol-sdk/browser";

export {
  ARWEAVE_TX_ID_RE,
  COMMENT_SCHEMA,
  CONTENT_ADDRESSED_COMMENT_ID_RE,
  MAX_BODY_LENGTH,
  PROTOCOL_NAME,
  SIGNATURE_DOMAIN,
  TOPNEWS_APP_ID,
  buildSafeSolscanTxUrl,
  isContentAddressedCommentId,
  isValidArweaveTxId,
  isValidSolanaTxSig,
  sdkItemThreadTargetUrl,
  validateCustomIndexerOrigin,
};

export type {
  BodyFormat,
  CanonicalCommentV1,
  CommentProofResponse,
  CommentTarget,
  CommentTargetType,
  IngestForceIncludeResponse,
  LocalVerificationResult,
};

/** Accepts both 64-char content-addressed hex IDs and legacy CUIDs / Mongo ObjectIds. */
export const RICH_MANS_CATEGORY_KEY = "a-rich-mans-news";
export const RICH_MANS_PATH_PREFIX = "/a-rich-mans-news";

function hasRichMansPathPrefix(rawPath: string): boolean {
  const clean = rawPath.trim().toLowerCase().replace(/^\/+/, "");
  return clean === RICH_MANS_CATEGORY_KEY || clean.startsWith(`${RICH_MANS_CATEGORY_KEY}/`);
}

export function isGatedRichMansTargetUrl(targetId?: string | null): boolean {
  if (typeof targetId !== "string") return false;
  const trimmed = targetId.trim();
  if (!trimmed) return false;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      return hasRichMansPathPrefix(new URL(trimmed).pathname);
    }
  } catch {
    /* fall through to path inspection */
  }
  const pathOnly = trimmed.split(/[?#]/, 1)[0] ?? "";
  return hasRichMansPathPrefix(pathOnly);
}

export function isGatedRichMansCategoryOrPath(
  categoryKey?: string | null,
  pathPrefix?: string | null,
): boolean {
  if (
    typeof categoryKey === "string" &&
    categoryKey.trim().toLowerCase() === RICH_MANS_CATEGORY_KEY
  ) {
    return true;
  }
  if (typeof pathPrefix === "string" && pathPrefix.trim() && hasRichMansPathPrefix(pathPrefix)) {
    return true;
  }
  return false;
}

export function isGatedRichMansComment(
  comment?: Pick<LegacyComment, "category" | "categoryTag" | "targetId"> | null,
): boolean {
  if (!comment) return false;
  return (
    isGatedRichMansCategoryOrPath(comment.category, null) ||
    isGatedRichMansCategoryOrPath(comment.categoryTag, null) ||
    isGatedRichMansTargetUrl(comment.targetId)
  );
}

export const VALID_COMMENT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidCommentId(id?: string | null): boolean {
  if (typeof id !== "string") return false;
  const trimmed = id.trim();
  return isContentAddressedCommentId(trimmed) || VALID_COMMENT_ID_RE.test(trimmed);
}

export function safeArweaveUrl(
  arweaveTxId?: string | null,
  arweaveUrl?: string | null,
): string | null {
  if (typeof arweaveTxId === "string" && arweaveTxId.trim().length > 0) {
    // Fail closed when an explicit arweaveTxId is invalid — never fall back to arweaveUrl.
    return buildSafeArweaveUrl(arweaveTxId.trim());
  }
  const cleanUrl = typeof arweaveUrl === "string" ? arweaveUrl.trim() : "";
  if (cleanUrl) {
    if (cleanUrl.includes("?") || cleanUrl.includes("#")) {
      return null;
    }
    try {
      const parsed = new URL(cleanUrl);
      if (
        parsed.protocol === "https:" &&
        parsed.hostname === "arweave.net" &&
        !parsed.port &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash
      ) {
        const match = /^\/([A-Za-z0-9_-]{43})$/.exec(parsed.pathname);
        if (match && ARWEAVE_TX_ID_RE.test(match[1])) {
          return `https://arweave.net/${match[1]}`;
        }
      }
    } catch {
      /* ignore invalid URL */
    }
  }
  return null;
}

export type CommentSource = "api" | "solana_force_include" | string;

export type ProtocolCommentNode = SdkProtocolCommentNode & {
  targetType?: string;
  bodyFormat?: string;
  contentAddressed?: boolean;
  authorHumanityTier?: number;
  authorReputation?: number;
  authorReputationUsdc?: number;
  authorBadges?: EarnedEmojiBadge[];
  authorStreakDays?: number;
  authorHumanityVerified?: boolean;
  authorGitcoinVerified?: boolean;
  authorOg69Verified?: boolean;
  authorOwnerWallet?: string | null;
  ownerWallet?: string | null;
  signerPubkey?: string | null;
  authorUser?: {
    username?: string | null;
    walletAddress?: string | null;
  } | null;
  onChainBatchId?: string | null;
  treeSize?: number | null;
  arweaveUrl?: string | null;
  forceIncludeTxSig?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  replies: ProtocolCommentNode[];
};

export type ProtocolCommentProof = CommentProofResponse & {
  commitTxSignature?: string | null;
  signedCreatedAt?: string;
  targetHash?: string;
};

export type ForceIncludePrepareResponse = PrepareForceIncludeResponse & {
  inboxAddress?: string;
  commentId?: string;
  arweaveTxId?: string | null;
  cid?: string | null;
};

export type ForceIncludeIngestResponse = IngestForceIncludeResponse & {
  ingestedComments?: string[] | number;
};

/** Canonical Comment Protocol Solana SPL Memo v2 Force-Include inbox address. */
export const CANONICAL_FORCE_INCLUDE_INBOX =
  "4gABtW8PD8chWvGgW32KxHMPF3L4rv2qqSRUFY96XSet";

export type EarnedEmojiBadge = {
  id: string;
  emoji: string;
  name: string;
  description?: string;
  category?: string;
  rarity?: string;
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
  targetId?: string;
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
  treeSize?: number | null;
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
  /** True when the author passed Gitcoin / Human Passport verification. */
  gitcoinVerified?: boolean;
  /** Earned commenter emoji badges shown after the author's name on comments. */
  authorBadges?: EarnedEmojiBadge[];
  /** Consecutive-day TopNews posting/commenting streak. */
  streakDays?: number;
  /** Cryptographic signer wallet/pubkey (may be an ephemeral delegated session key). */
  authorWallet?: string;
  /** Explicit cryptographic signer pubkey used for local Ed25519 verification. */
  signerPubkey?: string;
  /** Canonical owner wallet associated with the author's TopNews account/passport. */
  authorOwnerWallet?: string;
  /** True when `author` resolved from a canonical username rather than a truncated wallet fallback. */
  hasCanonicalAuthor?: boolean;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  /** True when loaded from the legacy TopNews Postgres comments/replies tables. */
  isLegacy?: boolean;
  /** True when this legacy record is a nested Reply (stored in the `Reply` table rather than `Comment`). */
  isReply?: boolean;
};

export const CUSTOM_INDEXER_STORAGE_KEY = "cp_custom_indexer_origin_v1";

export function loadCustomIndexerOrigin(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(CUSTOM_INDEXER_STORAGE_KEY);
    if (!val || !val.trim()) return null;
    return validateCustomIndexerOrigin(val, { allowDevLocalhost: import.meta.env.DEV });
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
  const clean = validateCustomIndexerOrigin(origin, { allowDevLocalhost: import.meta.env.DEV });
  if (!clean) {
    throw new Error(
      import.meta.env.DEV
        ? "Indexer URL must use https:// (or http://localhost for local nodes)."
        : "Indexer URL must use https://.",
    );
  }
  window.localStorage.setItem(CUSTOM_INDEXER_STORAGE_KEY, clean);
  return clean;
}

export function getCommentProtocolApiBase(): string {
  const fromEnv = import.meta.env.VITE_COMMENT_PROTOCOL_API_URL;
  const trimmed = typeof fromEnv === "string" ? fromEnv.trim().replace(/\/+$/, "") : "";
  if (import.meta.env.DEV && typeof window !== "undefined") {
    // Local Vite dev server proxies `/api/comment-protocol` -> commentprotocol.com.
    if (!trimmed || /^https?:\/\/(www\.)?commentprotocol\.com$/i.test(trimmed)) {
      return "/api/comment-protocol";
    }
    return trimmed;
  }
  // Production browsers connect directly to https://www.commentprotocol.com (CORS enabled)
  // to eliminate Vercel rewrite double-proxying overhead.
  return trimmed || "https://www.commentprotocol.com";
}

/**
 * Returns the active read-only Comment Protocol base URL, respecting any
 * user-configured community indexer override in localStorage.
 */
export function getActiveReadProtocolBaseUrl(): string {
  return loadCustomIndexerOrigin() ?? getCommentProtocolApiBase();
}

const CANONICAL_PUBLIC_ORIGIN = (
  import.meta.env.VITE_CANONICAL_PUBLIC_ORIGIN || "https://topnews.network"
)
  .trim()
  .replace(/\/+$/, "");

/** Client tag for TopNews headline root comments on the Comment Protocol ZK rollup. */
export const HEADLINE_COMMENT_CLIENT = "topnews-headline";

export function itemThreadTargetUrl(pathPrefix: string, itemId: string): CommentTarget {
  return sdkItemThreadTargetUrl(CANONICAL_PUBLIC_ORIGIN, pathPrefix, itemId);
}

/**
 * Deterministic target URL for a TopNews headline submission itself (distinct from `/item/:id`
 * so headlines are first-class signed `comment.v1` objects on the ZK rollup without appearing
 * as duplicate comments inside their own discussion thread).
 */
export function headlineTargetUrl(pathPrefix: string, itemId: string): CommentTarget {
  return sdkHeadlineTargetUrl(CANONICAL_PUBLIC_ORIGIN, pathPrefix, itemId);
}

function sanitizeProtocolBadges(raw: unknown): EarnedEmojiBadge[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: EarnedEmojiBadge[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const emoji = typeof rec.emoji === "string" ? rec.emoji.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    if (!id || !emoji || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      emoji,
      name,
      ...(typeof rec.description === "string" ? { description: rec.description } : {}),
      ...(typeof rec.category === "string" ? { category: rec.category } : {}),
      ...(typeof rec.rarity === "string" ? { rarity: rec.rarity } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

export function protocolNodeToLegacyComment(
  n: ProtocolCommentNode,
  category?: string,
  itemId = "",
): LegacyComment {
  const cat = isGatedRichMansTargetUrl(n.targetId)
    ? RICH_MANS_CATEGORY_KEY
    : (category ?? n.categoryTag ?? "Crypto");
  const resolvedItem = itemIdFromTargetUrl(n.targetId ?? "") || itemId;
  const childNodes = Array.isArray(n.replies)
    ? n.replies.map((r) => protocolNodeToLegacyComment(r, cat, resolvedItem))
    : [];
  const resolvedArweaveUrl = safeArweaveUrl(n.arweaveTxId, n.arweaveUrl);
  const signerPubkey = (n.signerPubkey ?? n.authorWallet ?? "").trim();
  const ownerWallet =
    (n.authorOwnerWallet ?? n.ownerWallet ?? n.authorUser?.walletAddress ?? "").trim() ||
    undefined;
  const rawUsername =
    (typeof n.authorUsername === "string" && n.authorUsername.trim()) ||
    (typeof n.authorUser?.username === "string" && n.authorUser.username.trim()) ||
    "";
  const matchesWalletPrefix = (candidate: string, wallet?: string): boolean => {
    if (!candidate || !wallet || wallet.length < 8) return false;
    const prefix = wallet.slice(0, 8);
    return wallet.startsWith("0x")
      ? candidate.toLowerCase() === prefix.toLowerCase()
      : candidate === prefix;
  };
  const isWalletPrefixFallback =
    Boolean(rawUsername) &&
    (matchesWalletPrefix(rawUsername, signerPubkey) ||
      matchesWalletPrefix(rawUsername, ownerWallet));
  const canonicalUsername = isWalletPrefixFallback ? "" : rawUsername;
  const fallbackWallet = ownerWallet || signerPubkey;
  const resolvedAuthor = canonicalUsername || (fallbackWallet ? fallbackWallet.slice(0, 8) : "");
  const l1Badges = sanitizeProtocolBadges(n.authorBadges);
  const l1StreakDays =
    typeof n.authorStreakDays === "number" && Number.isFinite(n.authorStreakDays)
      ? Math.max(0, Math.floor(n.authorStreakDays))
      : undefined;
  const l1ReputationUsdc =
    typeof n.authorReputationUsdc === "number" && Number.isFinite(n.authorReputationUsdc)
      ? n.authorReputationUsdc
      : undefined;

  return {
    _id: n.id,
    author: resolvedAuthor,
    comment: n.body,
    createdAt: n.createdAt,
    points: Number(n.score ?? 0),
    replies: childNodes.map((r) => r._id),
    replyNodes: childNodes,
    item: resolvedItem,
    category: cat,
    parentId: n.parentId ?? null,
    cid: n.cid,
    cidHash: n.cidHash ?? undefined,
    targetId: n.targetId ?? undefined,
    targetHash: n.targetHash,
    signature: n.signature ?? undefined,
    nonce: n.nonce ?? undefined,
    client: n.client ?? undefined,
    signedCreatedAt: n.signedCreatedAt ?? undefined,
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
    treeSize: typeof n.treeSize === "number" && Number.isFinite(n.treeSize) ? n.treeSize : null,
    arweaveTxId: n.arweaveTxId ?? null,
    arweaveUrl: resolvedArweaveUrl,
    source: n.source ?? undefined,
    forceIncludeTxSig: n.forceIncludeTxSig ?? null,
    authorReputation: n.authorReputation,
    ...(l1ReputationUsdc !== undefined ? { reputationUsdc: l1ReputationUsdc } : {}),
    ...(typeof n.authorOg69Verified === "boolean"
      ? { og69Verified: n.authorOg69Verified }
      : {}),
    ...(typeof n.authorHumanityVerified === "boolean"
      ? { humanityVerified: n.authorHumanityVerified }
      : {}),
    ...(typeof n.authorGitcoinVerified === "boolean"
      ? { gitcoinVerified: n.authorGitcoinVerified }
      : {}),
    ...(l1StreakDays !== undefined ? { streakDays: l1StreakDays } : {}),
    ...(l1Badges ? { authorBadges: l1Badges } : {}),
    authorWallet: signerPubkey || undefined,
    signerPubkey: signerPubkey || undefined,
    authorOwnerWallet: ownerWallet,
    hasCanonicalAuthor: Boolean(canonicalUsername),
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
