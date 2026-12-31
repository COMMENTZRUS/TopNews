import {
  CommentProtocolClient,
  PROTOCOL_NAME,
  TOPNEWS_APP_ID,
  attachSignature,
  buildSignatureMessageAsync,
  buildUnsignedCommentAsync,
  clearWebDelegatedSession,
  computeTargetHashAsync,
  generateNonceBrowser,
  getOrCreateWebDelegatedSession,
  isContentAddressedCommentId,
  itemThreadTargetUrl as sdkItemThreadTargetUrl,
  recordWatchdogPost,
  sha256HexAsync,
  signWebCommentPayload,
  signWebSessionMessage,
  signWebVotePayload,
  verifyCommentLocally,
  type CanonicalCommentV1,
} from "@commentzrus/protocol-sdk/browser";
import {
  flattenProtocolRoots,
  getCommentProtocolApiBase,
  HEADLINE_COMMENT_CLIENT,
  headlineTargetUrl,
  isGatedRichMansCategoryOrPath,
  isValidCommentId,
  itemThreadTargetUrl,
  loadCustomIndexerOrigin,
  MAX_BODY_LENGTH,
  protocolNodeToLegacyComment,
  safeArweaveUrl,
  type CommentSource,
  type EarnedEmojiBadge,
  type ForceIncludeIngestResponse,
  type ForceIncludePrepareResponse,
  type LegacyComment,
  type ProtocolCommentNode,
  type ProtocolCommentProof,
} from "./constants";
import { apiFetch, extractApiError } from "../apiClient";
import { categoryKeyForPathPrefix } from "../categoryInstances";
import { invalidateAllCachedFeeds } from "../feedPrefetch";
import {
  emitHumanityStatusUpdate,
  type HumanityVerificationStatus,
} from "../humanity";
import type { ThreadFilter, ThreadSort } from "./thread-options";
import type { Transaction } from "@solana/web3.js";

export type { LegacyComment };

const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: "no-store" });

const client = new CommentProtocolClient(getCommentProtocolApiBase(), TOPNEWS_APP_ID, {
  fetchImpl: noStoreFetch,
});

const PRIVATE_TOPNEWS_BOARD = "a-rich-mans-news";

export function isPrivateHeadlineBoard(
  categoryKey?: string | null,
  pathPrefix?: string | null,
): boolean {
  const normCat = (categoryKey ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  if (normCat === PRIVATE_TOPNEWS_BOARD) return true;
  const normPrefix = (pathPrefix ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  return normPrefix === PRIVATE_TOPNEWS_BOARD;
}

export type ThreadReadMeta = {
  customIndexerOrigin: string | null;
  readError: string | null;
  usedFallbackToCanonical: boolean;
};

function buildThreadReadClient(
  baseUrl: string,
  threadOpts?: { sort?: string; filter?: string; forceFresh?: boolean },
): CommentProtocolClient {
  return new CommentProtocolClient(baseUrl, TOPNEWS_APP_ID, {
    fetchImpl: (input, init) => {
      let url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (threadOpts && url.includes("/api/v1/thread/")) {
        const extra = new URLSearchParams();
        if (threadOpts.sort) extra.set("sort", threadOpts.sort);
        if (threadOpts.filter) extra.set("filter", threadOpts.filter);
        if (threadOpts.forceFresh) extra.set("fresh", "1");
        const qs = extra.toString();
        if (qs) {
          url = `${url}${url.includes("?") ? "&" : "?"}${qs}`;
        }
      }
      return fetch(url, { ...init, cache: threadOpts?.forceFresh ? "no-store" : "default" });
    },
  });
}

/**
 * Read-only endpoints (`/api/v1/thread/:targetHash`, `/api/v1/comment/:commentId`,
 * `/api/v1/comment/:commentId/proof`, `/api/v1/apps/:appId/comments/recent`) respect
 * the optional user-configured self-hosted community indexer override validated via
 * `@commentzrus/protocol-sdk/browser`.
 */
function createReadClient(threadOpts?: {
  sort?: string;
  filter?: string;
  forceFresh?: boolean;
}): CommentProtocolClient {
  const customOrigin = loadCustomIndexerOrigin();
  const baseUrl = customOrigin ?? getCommentProtocolApiBase();
  return buildThreadReadClient(baseUrl, threadOpts);
}

export async function verifyLegacyCommentTreeLocally(
  nodes: LegacyComment[],
  expectedTargetHash?: string | Map<string, string>,
): Promise<LegacyComment[]> {
  return Promise.all(
    nodes.map(async (c) => {
      const resolvedExpectedHash =
        expectedTargetHash instanceof Map
          ? expectedTargetHash.get(c._id)
          : expectedTargetHash;
      const nextReplies = Array.isArray(c.replyNodes)
        ? await verifyLegacyCommentTreeLocally(
            c.replyNodes,
            expectedTargetHash instanceof Map ? expectedTargetHash : resolvedExpectedHash,
          )
        : c.replyNodes;
      if (c.isLegacy) {
        return nextReplies ? { ...c, replyNodes: nextReplies } : c;
      }
      const signerPubkey = c.signerPubkey || c.authorWallet;
      const isContentAddressed =
        Boolean(c.contentAddressed) || isContentAddressedCommentId(c._id);
      let localVerification = await verifyCommentLocally(
        {
          id: c._id,
          appId: TOPNEWS_APP_ID,
          body: c.comment,
          authorWallet: signerPubkey,
          parentId: c.parentId ?? null,
          targetHash: c.targetHash,
          cid: c.cid,
          cidHash: c.cidHash,
          signature: c.signature,
          nonce: c.nonce,
          client: c.client,
          signedCreatedAt: c.signedCreatedAt,
          createdAt: c.createdAt,
          merkleRoot: c.merkleRoot,
          leafHash: c.leafHash,
          leafIndex: c.leafIndex,
          merkleProof: c.merkleProof,
          treeSize: c.treeSize,
          arweaveTxId: c.arweaveTxId,
          source: c.source,
        },
        resolvedExpectedHash
          ? { expectedTargetHash: resolvedExpectedHash, appId: TOPNEWS_APP_ID }
          : { appId: TOPNEWS_APP_ID },
      );
      // H4: A content-addressed comment missing its Ed25519 signature must always surface a clear tampered reason.
      if (isContentAddressed && !c.signature) {
        localVerification = {
          ...localVerification,
          status: "tampered",
          sigValid: false,
          contentAddressed: true,
          summary:
            "Local verification failed: Content-addressed comment is missing Ed25519 signature",
        };
      }
      return {
        ...c,
        localVerification,
        ...(nextReplies ? { replyNodes: nextReplies } : {}),
      };
    }),
  );
}

function getPathPrefix(): string {
  return localStorage.getItem("tnItemPathPrefix") || "/crypto";
}

function getItemId(): string {
  return localStorage.getItem("selectedItem") || "";
}

function getCategoryKey(): string {
  return localStorage.getItem("tnCommentCategory") || "Crypto";
}

type LegacyApiCommentRow = {
  _id?: string;
  id?: string;
  author?: string;
  comment?: string;
  reply?: string;
  commentId?: string;
  parentReply?: string | null;
  createdAt?: string;
  points?: number;
  replies?: Array<string | LegacyApiCommentRow>;
  item?: string;
  category?: string;
};

function mapLegacyRow(
  row: LegacyApiCommentRow,
  fallbackCategory: string,
  fallbackItemId: string,
  isReply = false,
): LegacyComment {
  const rawReplies = Array.isArray(row.replies) ? row.replies : [];
  const replyIds: string[] = [];
  const replyNodes: LegacyComment[] = [];
  const resolvedCategory =
    (typeof row.category === "string" && row.category.trim()) || fallbackCategory;
  const resolvedItem =
    (typeof row.item === "string" && row.item.trim()) || fallbackItemId;

  for (const r of rawReplies) {
    if (typeof r === "string") {
      replyIds.push(r);
    } else if (r && typeof r === "object") {
      const mapped = mapLegacyRow(r, resolvedCategory, resolvedItem, true);
      replyIds.push(mapped._id);
      replyNodes.push(mapped);
    }
  }

  const resolvedIsReply =
    isReply ||
    (row.comment === undefined &&
      (row.reply !== undefined || Boolean(row.commentId) || row.parentReply !== undefined));

  const parentId = resolvedIsReply ? (row.parentReply ?? row.commentId ?? null) : null;

  return {
    _id: String(row._id ?? row.id ?? ""),
    author: String(row.author ?? ""),
    comment: String(row.comment ?? row.reply ?? ""),
    createdAt: String(row.createdAt ?? ""),
    points: Number(row.points ?? 0),
    replies: replyIds,
    ...(replyNodes.length > 0 ? { replyNodes } : {}),
    ...(parentId ? { parentId } : {}),
    item: resolvedItem,
    category: resolvedCategory,
    isLegacy: true,
    ...(resolvedIsReply ? { isReply: true } : {}),
  };
}

const LEGACY_COMMENTS_BATCH_SIZE = 100;
const LEGACY_REPLIES_BATCH_SIZE = 50;
const AUTHOR_BADGES_BATCH_SIZE = 100;
const RECENT_COMMENTS_PAGE_SIZE = 30;

function chunkIds(ids: string[], maxSize: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += maxSize) {
    chunks.push(ids.slice(i, i + maxSize));
  }
  return chunks;
}

async function fetchLegacyCommentsByIds(
  commentIds: string[],
  category: string,
  itemId: string,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const cleanIds = Array.from(
    new Set(commentIds.map((x) => String(x || "").trim()).filter(Boolean)),
  );
  if (cleanIds.length === 0) return [];
  const chunks = chunkIds(cleanIds, LEGACY_COMMENTS_BATCH_SIZE);
  const batches = await Promise.all(
    chunks.map(async (batch) => {
      try {
        const res = await apiFetch("/comments/comments/findbyIds", {
          method: "POST",
          token: accessToken,
          json: { comments: batch },
        });
        if (!res.ok) return [];
        const rows = (await res.json()) as LegacyApiCommentRow[];
        if (!Array.isArray(rows)) return [];
        return rows
          .filter((r) => r && (r._id || r.id))
          .map((r) => mapLegacyRow(r, category, itemId));
      } catch {
        return [];
      }
    }),
  );
  return batches.flat();
}

export async function fetchLegacyRepliesByIds(
  replyIds: string[],
  category?: string,
  itemId?: string,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const cleanIds = Array.from(
    new Set(replyIds.map((x) => String(x || "").trim()).filter(Boolean)),
  );
  if (cleanIds.length === 0) return [];
  const cat = category ?? getCategoryKey();
  const resolvedItem = itemId ?? getItemId();
  const chunks = chunkIds(cleanIds, LEGACY_REPLIES_BATCH_SIZE);
  const batches = await Promise.all(
    chunks.map(async (batch) => {
      try {
        const res = await apiFetch("/replies/replies/findbyIds", {
          method: "POST",
          token: accessToken,
          json: { replies: batch },
        });
        if (!res.ok) return [];
        const rows = (await res.json()) as LegacyApiCommentRow[];
        if (!Array.isArray(rows)) return [];
        return rows
          .filter((r) => r && (r._id || r.id))
          .map((r) => mapLegacyRow(r, cat, resolvedItem, true));
      } catch {
        return [];
      }
    }),
  );
  return batches.flat();
}

function collectAuthorsAndWallets(
  nodes: LegacyComment[],
  usernamesOut: Set<string>,
  walletsOut: Set<string>,
): void {
  for (const c of nodes) {
    if (c.author?.trim()) usernamesOut.add(c.author.trim());
    if (c.authorOwnerWallet?.trim()) walletsOut.add(c.authorOwnerWallet.trim());
    if (c.authorWallet?.trim()) walletsOut.add(c.authorWallet.trim());
    if (c.signerPubkey?.trim()) walletsOut.add(c.signerPubkey.trim());
    if (Array.isArray(c.replyNodes) && c.replyNodes.length > 0) {
      collectAuthorsAndWallets(c.replyNodes, usernamesOut, walletsOut);
    }
  }
}

export type AuthorBadgeInfo = {
  username?: string;
  reputationUsdc: number;
  og69Verified: boolean;
  humanityVerified?: boolean;
  gitcoinVerified?: boolean;
  streakDays?: number;
  badges?: EarnedEmojiBadge[];
};

const AUTHOR_BADGE_USERNAME_RE = /^[a-zA-Z0-9_.\- ]{1,64}$/;
const AUTHOR_BADGE_WALLET_RE = /^(?:0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;
const AUTHOR_BADGE_CACHE_TTL_MS = 60_000;
const AUTHOR_BADGE_CACHE_MAX = 500;
const authorBadgeCache = new Map<string, { info: AuthorBadgeInfo; at: number }>();

function readCachedAuthorBadge(key: string): AuthorBadgeInfo | undefined {
  const hit = authorBadgeCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > AUTHOR_BADGE_CACHE_TTL_MS) {
    authorBadgeCache.delete(key);
    return undefined;
  }
  return hit.info;
}

function writeCachedAuthorBadge(key: string, info: AuthorBadgeInfo): void {
  if (authorBadgeCache.size >= AUTHOR_BADGE_CACHE_MAX) {
    const oldest = authorBadgeCache.keys().next().value;
    if (oldest) authorBadgeCache.delete(oldest);
  }
  authorBadgeCache.set(key, { info, at: Date.now() });
}

export async function fetchAuthorBadges(
  usernames: string[],
  wallets: string[] = [],
): Promise<Record<string, AuthorBadgeInfo>> {
  const cleanUsernames = Array.from(
    new Set(usernames.map((u) => u.trim()).filter((u) => AUTHOR_BADGE_USERNAME_RE.test(u))),
  );
  const cleanWallets = Array.from(
    new Set(wallets.map((w) => w.trim()).filter((w) => AUTHOR_BADGE_WALLET_RE.test(w))),
  );
  if (cleanUsernames.length === 0 && cleanWallets.length === 0) return {};

  const merged: Record<string, AuthorBadgeInfo> = {};
  const missingUsernames: string[] = [];
  const missingWallets: string[] = [];

  for (const u of cleanUsernames) {
    const cached = readCachedAuthorBadge(u);
    if (cached) merged[u] = cached;
    else missingUsernames.push(u);
  }
  for (const w of cleanWallets) {
    const cached = readCachedAuthorBadge(w);
    if (cached) merged[w] = cached;
    else missingWallets.push(w);
  }

  if (missingUsernames.length === 0 && missingWallets.length === 0) {
    return merged;
  }

  const usernameChunks = chunkIds(missingUsernames, AUTHOR_BADGES_BATCH_SIZE);
  const walletChunks = chunkIds(missingWallets, AUTHOR_BADGES_BATCH_SIZE);
  const batchCount = Math.max(usernameChunks.length, walletChunks.length);

  const batchResults = await Promise.all(
    Array.from({ length: batchCount }, async (_, idx) => {
      const uBatch = usernameChunks[idx] ?? [];
      const wBatch = walletChunks[idx] ?? [];
      if (uBatch.length === 0 && wBatch.length === 0) return {};
      try {
        const params = new URLSearchParams();
        if (uBatch.length > 0) params.set("usernames", uBatch.join(","));
        if (wBatch.length > 0) params.set("wallets", wBatch.join(","));
        const res = await apiFetch(`/wallets/author-badges?${params.toString()}`, {
          cache: "default",
        });
        if (!res.ok) return {};
        const data = (await res.json()) as Record<string, AuthorBadgeInfo> | null;
        return data && typeof data === "object" ? data : {};
      } catch {
        return {};
      }
    }),
  );

  for (const part of batchResults) {
    for (const [key, info] of Object.entries(part)) {
      if (info && typeof info === "object") {
        merged[key] = info;
        writeCachedAuthorBadge(key, info);
      }
    }
  }
  return merged;
}

function canonicalBadgeDedupKey(id: string): string {
  // Normalize cross-site Humanity Protocol badge ID alias so the hand-scan badge never renders twice.
  return id === "humanity_verified" ? "verified_human" : id;
}

function mergeAuthorBadges(
  localBadges?: EarnedEmojiBadge[],
  l1Badges?: EarnedEmojiBadge[],
): EarnedEmojiBadge[] | undefined {
  const merged: EarnedEmojiBadge[] = [];
  const seen = new Set<string>();
  for (const list of [localBadges, l1Badges]) {
    if (!Array.isArray(list)) continue;
    for (const badge of list) {
      const id = typeof badge?.id === "string" ? badge.id.trim() : "";
      if (!id) continue;
      const key = canonicalBadgeDedupKey(id);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(badge);
    }
  }
  return merged.length > 0 ? merged : undefined;
}

function countSubtreeNodes(c: LegacyComment): number {
  if (Array.isArray(c.replyNodes) && c.replyNodes.length > 0) {
    return c.replyNodes.reduce((sum, child) => sum + 1 + countSubtreeNodes(child), 0);
  }
  return Array.isArray(c.replies) ? c.replies.length : 0;
}

function safeTimestamp(iso?: string): number {
  const ts = Date.parse(iso || "");
  return Number.isFinite(ts) ? ts : 0;
}

function sortCommentsByThreadSort(nodes: LegacyComment[], sort: ThreadSort): LegacyComment[] {
  const sorted = [...nodes];
  if (sort === "newest") {
    sorted.sort((a, b) => {
      const tsDiff = safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt);
      if (tsDiff !== 0) return tsDiff;
      return (b.points ?? 0) - (a.points ?? 0);
    });
    return sorted;
  }
  if (sort === "verified_human_first") {
    sorted.sort((a, b) => {
      const hDiff = Number(Boolean(b.humanityVerified)) - Number(Boolean(a.humanityVerified));
      if (hDiff !== 0) return hDiff;
      const scoreDiff =
        (b.points ?? 0) + (b.reputationUsdc ?? 0) - ((a.points ?? 0) + (a.reputationUsdc ?? 0));
      if (scoreDiff !== 0) return scoreDiff;
      return safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt);
    });
    return sorted;
  }
  if (sort === "controversial") {
    sorted.sort((a, b) => {
      const engA = countSubtreeNodes(a) * 2 + Math.abs(a.points ?? 0);
      const engB = countSubtreeNodes(b) * 2 + Math.abs(b.points ?? 0);
      if (engB !== engA) return engB - engA;
      return safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt);
    });
    return sorted;
  }
  // Default: "reputation"
  sorted.sort((a, b) => {
    const scoreA = (a.points ?? 0) + (a.reputationUsdc ?? 0);
    const scoreB = (b.points ?? 0) + (b.reputationUsdc ?? 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return safeTimestamp(b.createdAt) - safeTimestamp(a.createdAt);
  });
  return sorted;
}

function filterCommentsByThreadFilter(
  nodes: LegacyComment[],
  filter: ThreadFilter,
): LegacyComment[] {
  if (filter === "all") return nodes;
  const matches = (c: LegacyComment): boolean => {
    if (filter === "verified_human") return Boolean(c.humanityVerified);
    if (filter === "high_reputation") {
      return (typeof c.reputationUsdc === "number" && c.reputationUsdc >= 10) || Boolean(c.og69Verified);
    }
    if (filter === "staked_claims") return Boolean(c.hasActiveStake);
    return true;
  };
  const out: LegacyComment[] = [];
  for (const c of nodes) {
    if (!matches(c)) continue;
    const filteredReplies = Array.isArray(c.replyNodes)
      ? filterCommentsByThreadFilter(c.replyNodes, filter)
      : c.replyNodes;
    out.push(
      filteredReplies !== c.replyNodes ? { ...c, replyNodes: filteredReplies } : c,
    );
  }
  return out;
}

function applyReputationAndSort(
  nodes: LegacyComment[],
  badgeMap: Record<string, AuthorBadgeInfo>,
  sortMode: boolean | ThreadSort,
): LegacyComment[] {
  const mapped = nodes.map((c) => {
    const ownerWalletKey = c.authorOwnerWallet?.trim() || "";
    const signerWalletKey = (c.signerPubkey || c.authorWallet || "").trim();
    const info =
      (ownerWalletKey ? badgeMap[ownerWalletKey] : undefined) ??
      badgeMap[c.author] ??
      (ownerWalletKey.length >= 8 ? badgeMap[ownerWalletKey.slice(0, 8)] : undefined) ??
      (signerWalletKey ? badgeMap[signerWalletKey] : undefined) ??
      (signerWalletKey.length >= 8 ? badgeMap[signerWalletKey.slice(0, 8)] : undefined);
    const resolvedUsername = info?.username?.trim() || "";
    const resolvedAuthor = resolvedUsername || c.author;
    const hasCanonicalAuthor = Boolean(c.hasCanonicalAuthor || resolvedUsername || c.isLegacy);
    const localRep =
      typeof info?.reputationUsdc === "number" && Number.isFinite(info.reputationUsdc)
        ? info.reputationUsdc
        : 0;
    const l1Rep =
      typeof c.reputationUsdc === "number" && Number.isFinite(c.reputationUsdc)
        ? c.reputationUsdc
        : 0;
    const rep = Math.max(localRep, l1Rep);
    const og69Verified = Boolean(info?.og69Verified) || Boolean(c.og69Verified);
    const humanityVerified = Boolean(info?.humanityVerified) || Boolean(c.humanityVerified);
    const gitcoinVerified = Boolean(info?.gitcoinVerified) || Boolean(c.gitcoinVerified);
    const localStreak =
      typeof info?.streakDays === "number" && Number.isFinite(info.streakDays)
        ? Math.max(0, Math.floor(info.streakDays))
        : 0;
    const l1Streak =
      typeof c.streakDays === "number" && Number.isFinite(c.streakDays)
        ? Math.max(0, Math.floor(c.streakDays))
        : 0;
    const streakDays = Math.max(localStreak, l1Streak);
    const authorBadges = mergeAuthorBadges(info?.badges, c.authorBadges);
    const nextReplies = Array.isArray(c.replyNodes)
      ? applyReputationAndSort(c.replyNodes, badgeMap, sortMode)
      : c.replyNodes;
    return {
      ...c,
      author: resolvedAuthor,
      hasCanonicalAuthor,
      reputationUsdc: rep,
      og69Verified,
      humanityVerified,
      gitcoinVerified,
      streakDays,
      ...(authorBadges ? { authorBadges } : {}),
      ...(nextReplies ? { replyNodes: nextReplies } : {}),
    };
  });

  if (sortMode === false) return mapped;
  const resolvedSort: ThreadSort = sortMode === true ? "reputation" : sortMode;
  return sortCommentsByThreadSort(mapped, resolvedSort);
}

function readCachedBadgeSnapshotForNodes(
  nodes: LegacyComment[],
): Record<string, AuthorBadgeInfo> {
  const authors = new Set<string>();
  const wallets = new Set<string>();
  collectAuthorsAndWallets(nodes, authors, wallets);
  const snapshot: Record<string, AuthorBadgeInfo> = {};
  for (const u of authors) {
    const hit = readCachedAuthorBadge(u);
    if (hit) snapshot[u] = hit;
  }
  for (const w of wallets) {
    const hit = readCachedAuthorBadge(w);
    if (hit) snapshot[w] = hit;
  }
  return snapshot;
}

export async function enrichCommentsWithAuthors(
  nodes: LegacyComment[],
  sortByReputation: boolean,
): Promise<LegacyComment[]> {
  if (nodes.length === 0) return [];
  const authors = new Set<string>();
  const wallets = new Set<string>();
  collectAuthorsAndWallets(nodes, authors, wallets);
  const badgeMap = await fetchAuthorBadges(Array.from(authors), Array.from(wallets));
  return applyReputationAndSort(nodes, badgeMap, sortByReputation);
}

function recordExpectedHashTree(
  nodes: LegacyComment[],
  expectedHash: string,
  map: Map<string, string>,
): void {
  for (const c of nodes) {
    if (c._id && !map.has(c._id)) {
      map.set(c._id, expectedHash);
    }
    if (Array.isArray(c.replyNodes) && c.replyNodes.length > 0) {
      recordExpectedHashTree(c.replyNodes, expectedHash, map);
    }
  }
}

const BOOT_PREFETCH_TTL_MS = 15_000;

async function fetchDualOriginProtocolThreads(
  readClient: CommentProtocolClient,
  primaryHash: string,
  legacyHash: string | null,
  category: string,
  itemId: string,
  allowBootPrefetch = false,
  expectedTargetKey?: string,
): Promise<{ comments: LegacyComment[]; expectedHashById: Map<string, string> }> {
  const fetchPrimary = async (): Promise<ProtocolCommentNode[]> => {
    if (allowBootPrefetch && typeof window !== "undefined") {
      const win = window as Window & {
        __tnPrefetchThread?: {
          targetKey: string;
          at?: number;
          promise: Promise<{ hash: string; comments: ProtocolCommentNode[] } | null>;
        };
      };
      if (win.__tnPrefetchThread) {
        const early = win.__tnPrefetchThread;
        const isFresh = !early.at || Date.now() - early.at <= BOOT_PREFETCH_TTL_MS;
        const matchesTarget = Boolean(
          early.targetKey &&
            expectedTargetKey &&
            early.targetKey.toLowerCase() === expectedTargetKey.toLowerCase(),
        );
        if (!isFresh) {
          win.__tnPrefetchThread = undefined;
        } else if (matchesTarget) {
          win.__tnPrefetchThread = undefined;
          try {
            const hit = await early.promise;
            if (hit && hit.hash === primaryHash && Array.isArray(hit.comments)) {
              return hit.comments;
            }
          } catch {
            /* fall back to readClient */
          }
        }
      }
    }
    return readClient.fetchThread(primaryHash, TOPNEWS_APP_ID) as Promise<ProtocolCommentNode[]>;
  };

  const [primaryResult, legacyResult] = await Promise.allSettled([
    fetchPrimary(),
    legacyHash
      ? (readClient.fetchThread(legacyHash, TOPNEWS_APP_ID) as Promise<ProtocolCommentNode[]>)
      : Promise.resolve([] as ProtocolCommentNode[]),
  ]);

  if (
    primaryResult.status === "rejected" &&
    (!legacyHash || legacyResult.status === "rejected")
  ) {
    throw primaryResult.reason;
  }

  const primaryList =
    primaryResult.status === "fulfilled" && Array.isArray(primaryResult.value)
      ? flattenProtocolRoots(primaryResult.value, category, itemId)
      : [];
  const legacyProtocolList =
    legacyResult.status === "fulfilled" && Array.isArray(legacyResult.value)
      ? flattenProtocolRoots(legacyResult.value, category, itemId)
      : [];

  const expectedHashById = new Map<string, string>();
  recordExpectedHashTree(primaryList, primaryHash, expectedHashById);
  if (legacyHash) {
    recordExpectedHashTree(legacyProtocolList, legacyHash, expectedHashById);
  }

  const combined: LegacyComment[] = [];
  const seen = new Set<string>();
  for (const c of [...primaryList, ...legacyProtocolList]) {
    if (!c._id || seen.has(c._id)) continue;
    seen.add(c._id);
    combined.push(c);
  }

  return { comments: combined, expectedHashById };
}

const MAX_PRIVATE_REPLY_HYDRATION_DEPTH = 10;

async function hydratePrivateReplyTrees(
  comments: LegacyComment[],
  itemId: string,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const pendingIds = new Set<string>();
  const collectMissing = (nodes: LegacyComment[]) => {
    for (const node of nodes) {
      const existing = new Set((node.replyNodes ?? []).map((r) => r._id));
      for (const rid of node.replies ?? []) {
        if (rid && !existing.has(rid)) pendingIds.add(rid);
      }
      if (node.replyNodes?.length) {
        collectMissing(node.replyNodes);
      }
    }
  };
  collectMissing(comments);
  if (pendingIds.size === 0) return comments;

  const replyById = new Map<string, LegacyComment>();
  const fetchedIds = new Set<string>();
  let frontier = Array.from(pendingIds);

  for (let depth = 0; depth < MAX_PRIVATE_REPLY_HYDRATION_DEPTH && frontier.length > 0; depth++) {
    const batchIds = frontier.filter((rid) => !fetchedIds.has(rid));
    if (batchIds.length === 0) break;
    for (const rid of batchIds) fetchedIds.add(rid);

    const fetched = await fetchLegacyRepliesByIds(
      batchIds,
      PRIVATE_TOPNEWS_BOARD,
      itemId,
      accessToken,
    );
    const nextFrontier: string[] = [];
    const registerTree = (node: LegacyComment): LegacyComment => {
      const normalized: LegacyComment = {
        ...node,
        category: PRIVATE_TOPNEWS_BOARD,
        item: node.item || itemId,
        isLegacy: true,
        isReply: true,
        ...(node.replyNodes ? { replyNodes: node.replyNodes.map(registerTree) } : {}),
      };
      if (normalized._id) {
        replyById.set(normalized._id, normalized);
      }
      const hydratedChildIds = new Set((normalized.replyNodes ?? []).map((c) => c._id));
      for (const childId of normalized.replies ?? []) {
        if (childId && !hydratedChildIds.has(childId) && !fetchedIds.has(childId)) {
          nextFrontier.push(childId);
        }
      }
      return normalized;
    };
    for (const row of fetched) {
      registerTree(row);
    }
    frontier = nextFrontier;
  }

  const attachTree = (node: LegacyComment, visited: Set<string>): LegacyComment => {
    const existingById = new Map((node.replyNodes ?? []).map((r) => [r._id, r]));
    const attached: LegacyComment[] = [];
    for (const rid of node.replies ?? []) {
      if (!rid || visited.has(rid)) continue;
      const child = existingById.get(rid) ?? replyById.get(rid);
      if (!child) continue;
      const nextVisited = new Set(visited);
      nextVisited.add(rid);
      attached.push(attachTree(child, nextVisited));
    }
    if (attached.length === 0 && node.replyNodes?.length) {
      for (const child of node.replyNodes) {
        if (!child._id || visited.has(child._id)) continue;
        const nextVisited = new Set(visited);
        nextVisited.add(child._id);
        attached.push(attachTree(child, nextVisited));
      }
    }
    return {
      ...node,
      category: PRIVATE_TOPNEWS_BOARD,
      item: node.item || itemId,
      isLegacy: true,
      ...(attached.length > 0 ? { replyNodes: attached } : {}),
    };
  };

  return comments.map((c) => attachTree(c, new Set(c._id ? [c._id] : [])));
}

async function fetchPrivateBoardThreadComments(
  itemId: string,
  legacyCommentIds: string[] | undefined,
  accessToken: string | null | undefined,
  sort: ThreadSort,
  filter: ThreadFilter = "all",
): Promise<LegacyComment[]> {
  let resolvedIds: string[] = Array.isArray(legacyCommentIds) ? legacyCommentIds : [];

  try {
    const itemRes = await apiFetch(`/items/${encodeURIComponent(itemId)}`, {
      method: "GET",
      token: accessToken,
      cache: "no-store",
    });
    if (itemRes.ok) {
      const itemDoc = (await itemRes.json().catch(() => null)) as {
        comments?: unknown;
      } | null;
      if (Array.isArray(itemDoc?.comments)) {
        resolvedIds = itemDoc.comments
          .map((cid) => String(cid || "").trim())
          .filter(Boolean);
      }
    }
  } catch {
    /* fall back to caller-supplied legacyCommentIds */
  }

  if (resolvedIds.length === 0) return [];

  const baseComments = await fetchLegacyCommentsByIds(
    resolvedIds,
    PRIVATE_TOPNEWS_BOARD,
    itemId,
    accessToken,
  );
  if (baseComments.length === 0) return [];

  const normalizedComments = baseComments.map((c) => ({
    ...c,
    category: PRIVATE_TOPNEWS_BOARD,
    item: c.item || itemId,
    isLegacy: true,
  }));

  const hydrated = await hydratePrivateReplyTrees(normalizedComments, itemId, accessToken);
  const authors = new Set<string>();
  const wallets = new Set<string>();
  collectAuthorsAndWallets(hydrated, authors, wallets);
  const badgeMap = await fetchAuthorBadges(Array.from(authors), Array.from(wallets));
  const enrichedAndSorted = applyReputationAndSort(hydrated, badgeMap, sort);
  return filterCommentsByThreadFilter(enrichedAndSorted, filter);
}

const THREAD_CACHE_FRESH_MS = 20_000;
const THREAD_CACHE_STALE_MS = 3 * 60_000;
const THREAD_CACHE_MAX_ENTRIES = 60;

type CachedThreadEntry = {
  comments: LegacyComment[];
  meta: ThreadReadMeta;
  at: number;
};

type InFlightThreadEntry = {
  promise: Promise<{ comments: LegacyComment[]; meta: ThreadReadMeta }>;
  partial?: { comments: LegacyComment[]; meta: ThreadReadMeta };
  partialListeners: Set<(comments: LegacyComment[], meta: ThreadReadMeta) => void>;
};

const publicThreadCache = new Map<string, CachedThreadEntry>();
const publicThreadInFlight = new Map<string, InFlightThreadEntry>();

function makePublicThreadCacheKey(
  prefix: string,
  id: string,
  sort: ThreadSort,
  filter: ThreadFilter,
  legacyIds: string[] | undefined,
  customOrigin: string | null,
): string {
  const legacyKey = Array.isArray(legacyIds) && legacyIds.length > 0 ? legacyIds.join(",") : "";
  return `${customOrigin ?? ""}|${prefix}|${id}|${sort}|${filter}|${legacyKey}`;
}

export function readCachedItemThread(
  pathPrefix?: string,
  itemId?: string,
  opts?: { sort?: ThreadSort; filter?: ThreadFilter; legacyCommentIds?: string[] },
): { comments: LegacyComment[]; meta: ThreadReadMeta; fresh: boolean } | null {
  const prefix = pathPrefix ?? getPathPrefix();
  const id = itemId ?? getItemId();
  if (!id || isPrivateHeadlineBoard(null, prefix)) return null;
  const sort = opts?.sort ?? "reputation";
  const filter = opts?.filter ?? "all";
  const customOrigin = loadCustomIndexerOrigin();
  const key = makePublicThreadCacheKey(
    prefix,
    id,
    sort,
    filter,
    opts?.legacyCommentIds,
    customOrigin,
  );
  let hit = publicThreadCache.get(key);
  // Also allow reusing a prefetched protocol-only cache entry when caller has no legacy IDs.
  if (!hit && opts?.legacyCommentIds?.length) {
    hit = publicThreadCache.get(
      makePublicThreadCacheKey(prefix, id, sort, filter, undefined, customOrigin),
    );
  }
  if (!hit) return null;
  const age = Date.now() - hit.at;
  if (age > THREAD_CACHE_STALE_MS) {
    publicThreadCache.delete(key);
    return null;
  }
  return { comments: hit.comments, meta: hit.meta, fresh: age < THREAD_CACHE_FRESH_MS };
}

export function invalidateCachedItemThread(pathPrefix?: string, itemId?: string): void {
  const prefix = pathPrefix ?? getPathPrefix();
  const id = itemId ?? getItemId();
  if (!id) return;
  const needle = `|${prefix}|${id}|`;
  for (const key of Array.from(publicThreadCache.keys())) {
    if (key.includes(needle)) publicThreadCache.delete(key);
  }
  for (const key of Array.from(publicThreadInFlight.keys())) {
    if (key.includes(needle)) publicThreadInFlight.delete(key);
  }
}

export function prefetchItemThreadComments(
  pathPrefix: string,
  itemId: string,
  category?: string,
): void {
  if (!itemId || isPrivateHeadlineBoard(category, pathPrefix)) return;
  const cached = readCachedItemThread(pathPrefix, itemId);
  if (cached?.fresh) return;
  void fetchItemThreadComments(pathPrefix, itemId, category).catch(() => {
    /* best-effort hover prefetch */
  });
}

const sessionWarmInFlight = new Map<string, Promise<void>>();

/**
 * Silently pre-mints & caches the ephemeral Ed25519 delegated session key before the user clicks
 * "Add Comment" / "Post reply" so comment signing completes in < 2ms with zero network roundtrip.
 */
export function warmWebDelegatedSession(
  getAccessToken: () => Promise<string | null>,
  ownerId?: string | null,
): void {
  const cleanOwner = (ownerId || "").trim();
  if (!cleanOwner) return;
  if (sessionWarmInFlight.has(cleanOwner)) return;
  const p = getOrCreateWebDelegatedSession(getAccessToken, cleanOwner, {
    baseUrl: getCommentProtocolApiBase(),
  })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      if (sessionWarmInFlight.get(cleanOwner) === p) {
        sessionWarmInFlight.delete(cleanOwner);
      }
    });
  sessionWarmInFlight.set(cleanOwner, p);
}

export async function fetchItemThreadComments(
  pathPrefix?: string,
  itemId?: string,
  category?: string,
  opts?: {
    sort?: ThreadSort;
    filter?: ThreadFilter;
    onReadMeta?: (meta: ThreadReadMeta) => void;
    onPartialComments?: (comments: LegacyComment[]) => void;
    forceFresh?: boolean;
  },
  legacyCommentIds?: string[],
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const prefix = pathPrefix ?? getPathPrefix();
  const id = itemId ?? getItemId();
  const cat = category ?? categoryKeyForPathPrefix(prefix);
  const isPrivateBoard = isPrivateHeadlineBoard(cat, prefix);

  if (!id) {
    opts?.onReadMeta?.({
      customIndexerOrigin: isPrivateBoard ? null : loadCustomIndexerOrigin(),
      readError: null,
      usedFallbackToCanonical: false,
    });
    return [];
  }

  // H-V3-1: Private `a-rich-mans-news` threads NEVER call public Comment Protocol or any custom indexer.
  if (isPrivateBoard) {
    opts?.onReadMeta?.({
      customIndexerOrigin: null,
      readError: null,
      usedFallbackToCanonical: false,
    });
    return fetchPrivateBoardThreadComments(
      id,
      legacyCommentIds,
      accessToken,
      opts?.sort ?? "reputation",
      opts?.filter ?? "all",
    );
  }

  const threadOpts = {
    sort: opts?.sort ?? "reputation",
    filter: opts?.filter ?? "all",
    forceFresh: Boolean(opts?.forceFresh),
  };
  const customOrigin = loadCustomIndexerOrigin();
  const cacheKey = makePublicThreadCacheKey(
    prefix,
    id,
    threadOpts.sort,
    threadOpts.filter,
    legacyCommentIds,
    customOrigin,
  );

  // Coalesce concurrent hover-prefetch + page-mount thread loads into one network request,
  // while immediately delivering partial comments to newly mounted UI callers.
  if (!opts?.forceFresh && import.meta.env.MODE !== "test") {
    const inFlight = publicThreadInFlight.get(cacheKey);
    if (inFlight) {
      let listener: ((comments: LegacyComment[], meta: ThreadReadMeta) => void) | null = null;
      if (opts?.onPartialComments) {
        if (inFlight.partial) {
          opts.onReadMeta?.(inFlight.partial.meta);
          opts.onPartialComments(inFlight.partial.comments);
        } else {
          listener = (comments, meta) => {
            opts.onReadMeta?.(meta);
            opts.onPartialComments?.(comments);
          };
          inFlight.partialListeners.add(listener);
        }
      }
      try {
        const res = await inFlight.promise;
        opts?.onReadMeta?.(res.meta);
        return res.comments;
      } finally {
        if (listener) inFlight.partialListeners.delete(listener);
      }
    }
  }

  const partialListeners = new Set<(comments: LegacyComment[], meta: ThreadReadMeta) => void>();
  if (opts?.onPartialComments) {
    partialListeners.add((comments, meta) => {
      opts.onReadMeta?.(meta);
      opts.onPartialComments?.(comments);
    });
  }
  const entry: InFlightThreadEntry = {
    promise: Promise.resolve({
      comments: [],
      meta: { customIndexerOrigin: customOrigin, readError: null, usedFallbackToCanonical: false },
    }),
    partialListeners,
  };

  const loadThread = async (): Promise<{ comments: LegacyComment[]; meta: ThreadReadMeta }> => {
    const fetchProtocolComments = async (): Promise<{
      comments: LegacyComment[];
      expectedHashById: Map<string, string>;
      meta: ThreadReadMeta;
    }> => {
      const target = itemThreadTargetUrl(prefix, id);
      const primaryHash = await computeTargetHashAsync(target.type, target.id);
      // H8: Always merge historical toptop.network threads alongside topnews.network threads
      // using sdkItemThreadTargetUrl for consistent URL encoding.
      let legacyHash: string | null = null;
      if (target.id.includes("://topnews.network")) {
        const legacyTarget = sdkItemThreadTargetUrl("https://toptop.network", prefix, id);
        const computedLegacy = await computeTargetHashAsync(legacyTarget.type, legacyTarget.id);
        if (computedLegacy !== primaryHash) {
          legacyHash = computedLegacy;
        }
      }

      try {
        const readClient = createReadClient(threadOpts);
        const allowBootPrefetch =
          !customOrigin &&
          !threadOpts.forceFresh &&
          threadOpts.sort === "reputation" &&
          threadOpts.filter === "all";
        const expectedTargetKey = `${prefix.toLowerCase().replace(/\/+$/, "")}:${id}`;
        const result = await fetchDualOriginProtocolThreads(
          readClient,
          primaryHash,
          legacyHash,
          cat,
          id,
          allowBootPrefetch,
          expectedTargetKey,
        );
        return {
          ...result,
          meta: {
            customIndexerOrigin: customOrigin,
            readError: null,
            usedFallbackToCanonical: false,
          },
        };
      } catch (primaryErr) {
        const errMessage =
          primaryErr instanceof Error && primaryErr.message
            ? primaryErr.message
            : "Network or CSP error while loading comments";

        if (customOrigin) {
          try {
            const canonicalClient = buildThreadReadClient(getCommentProtocolApiBase(), threadOpts);
            const fallbackResult = await fetchDualOriginProtocolThreads(
              canonicalClient,
              primaryHash,
              legacyHash,
              cat,
              id,
            );
            return {
              ...fallbackResult,
              meta: {
                customIndexerOrigin: customOrigin,
                readError: `Custom indexer (${customOrigin}) failed (${errMessage}). Showing default Comment Protocol indexer.`,
                usedFallbackToCanonical: true,
              },
            };
          } catch {
            return {
              comments: [],
              expectedHashById: new Map(),
              meta: {
                customIndexerOrigin: customOrigin,
                readError: `Custom indexer (${customOrigin}) failed (${errMessage}).`,
                usedFallbackToCanonical: false,
              },
            };
          }
        }

        return {
          comments: [],
          expectedHashById: new Map(),
          meta: {
            customIndexerOrigin: null,
            readError: `Could not reach Comment Protocol indexer (${errMessage}).`,
            usedFallbackToCanonical: false,
          },
        };
      }
    };

    const shouldFetchLegacy =
      Array.isArray(legacyCommentIds) &&
      legacyCommentIds.length > 0 &&
      threadOpts.filter !== "verified_human";

    const [protocolResult, legacyList] = await Promise.all([
      fetchProtocolComments(),
      shouldFetchLegacy
        ? fetchLegacyCommentsByIds(legacyCommentIds, cat, id, accessToken)
        : Promise.resolve([]),
    ]);

    const merged: LegacyComment[] = [];
    const seen = new Set<string>();
    for (const c of [...protocolResult.comments, ...legacyList]) {
      if (!c._id || seen.has(c._id)) continue;
      seen.add(c._id);
      merged.push(c);
    }

    if (merged.length === 0) {
      return { comments: [], meta: protocolResult.meta };
    }

    // Progressive render: paint comments IMMEDIATELY once Comment Protocol L1 responds (~90-300ms)
    // using any already-cached author badges + L1 metadata instead of blocking 1-2s on /wallets/author-badges.
    // M-13: Apply unified post-enrichment sorting for ALL `ThreadSort` values across hybrid threads.
    const cachedBadges = readCachedBadgeSnapshotForNodes(merged);
    const instant = applyReputationAndSort(merged, cachedBadges, threadOpts.sort);
    entry.partial = { comments: instant, meta: protocolResult.meta };
    for (const listener of entry.partialListeners) {
      try {
        listener(instant, protocolResult.meta);
      } catch {
        /* ignore subscriber error */
      }
    }

    // Run TopNews author badge enrichment AND local Ed25519 + Merkle verification IN PARALLEL.
    const authors = new Set<string>();
    const wallets = new Set<string>();
    collectAuthorsAndWallets(merged, authors, wallets);
    const [badgeMap, verifiedTree] = await Promise.all([
      fetchAuthorBadges(Array.from(authors), Array.from(wallets)),
      verifyLegacyCommentTreeLocally(merged, protocolResult.expectedHashById),
    ]);
    const finalComments = applyReputationAndSort(verifiedTree, badgeMap, threadOpts.sort);
    return { comments: finalComments, meta: protocolResult.meta };
  };

  const promise = loadThread()
    .then((result) => {
      if (!result.meta.readError && import.meta.env.MODE !== "test") {
        if (publicThreadCache.size >= THREAD_CACHE_MAX_ENTRIES) {
          const oldest = publicThreadCache.keys().next().value;
          if (oldest) publicThreadCache.delete(oldest);
        }
        publicThreadCache.set(cacheKey, {
          comments: result.comments,
          meta: result.meta,
          at: Date.now(),
        });
      }
      return result;
    })
    .finally(() => {
      if (publicThreadInFlight.get(cacheKey) === entry) {
        publicThreadInFlight.delete(cacheKey);
      }
    });

  entry.promise = promise;
  if (import.meta.env.MODE !== "test") {
    publicThreadInFlight.set(cacheKey, entry);
  }
  const result = await promise;
  opts?.onReadMeta?.(result.meta);
  return result.comments;
}

type PostedCommentResult = Awaited<ReturnType<CommentProtocolClient["postComment"]>> & {
  contentAddressed?: boolean;
  arweaveTxId?: string | null;
  arweaveUrl?: string | null;
  source?: CommentSource;
};

export async function postItemComment(input: {
  body: string;
  pathPrefix?: string;
  itemId?: string;
  parentId?: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  signMessage?: (message: string, address: string) => Promise<string>;
  walletAddress?: string | null;
  ownerWallet?: string | null;
  ensureWallet?: () => Promise<string | null>;
  authorLabel?: string;
  accessToken?: string | null;
  ownerId?: string | null;
  getAccessToken?: () => Promise<string | null>;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
}): Promise<LegacyComment> {
  const prefix = input.pathPrefix ?? getPathPrefix();
  const id = input.itemId ?? getItemId();
  const resolvedCategory = categoryKeyForPathPrefix(prefix);

  const cleanParentId =
    input.parentId && isValidCommentId(input.parentId) ? input.parentId.trim() : null;

  const tokenProvider = input.getAccessToken ?? (async () => input.accessToken ?? null);
  let activeAccessToken: string | null = input.accessToken ?? null;
  const resolveFreshAccessToken = async (): Promise<string | null> => {
    const fresh = await tokenProvider().catch(() => null);
    if (fresh) {
      activeAccessToken = fresh;
      return fresh;
    }
    return activeAccessToken;
  };

  const cleanAuthorLabel = input.authorLabel?.trim() || undefined;

  // H-V3-1: Private `a-rich-mans-news` board posts strictly to TopNews-API with Bearer auth
  // (zero wallet signing, zero Comment Protocol calls, zero Watchdog/L1 mirroring).
  if (isPrivateHeadlineBoard(resolvedCategory, prefix)) {
    const token = await resolveFreshAccessToken();
    if (!token) {
      throw new Error("Sign in to post on A Rich Man's News.");
    }

    if (!cleanParentId) {
      if (!id) {
        throw new Error("Missing story item ID.");
      }
      const res = await apiFetch("/comments", {
        method: "POST",
        token,
        json: { itemId: id, comment: input.body },
      });
      if (!res.ok) {
        throw new Error(await extractApiError(res, `Failed to post comment (${res.status})`));
      }
      const row = (await res.json()) as LegacyApiCommentRow;
      invalidateAllCachedFeeds();
      const mapped = mapLegacyRow(row, PRIVATE_TOPNEWS_BOARD, id, false);
      return {
        ...mapped,
        author: mapped.author || cleanAuthorLabel || "",
        hasCanonicalAuthor: Boolean(mapped.author || cleanAuthorLabel),
        category: PRIVATE_TOPNEWS_BOARD,
        item: mapped.item || id,
        isLegacy: true,
        replyNodes: mapped.replyNodes ?? [],
      };
    }

    const res = await apiFetch("/replies", {
      method: "POST",
      token,
      json: { parentId: cleanParentId, reply: input.body },
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, `Failed to post reply (${res.status})`));
    }
    const row = (await res.json()) as LegacyApiCommentRow;
    invalidateAllCachedFeeds();
    const mapped = mapLegacyRow(row, PRIVATE_TOPNEWS_BOARD, id, true);
    return {
      ...mapped,
      author: mapped.author || cleanAuthorLabel || "",
      hasCanonicalAuthor: Boolean(mapped.author || cleanAuthorLabel),
      category: PRIVATE_TOPNEWS_BOARD,
      item: mapped.item || id,
      parentId: mapped.parentId ?? cleanParentId,
      isLegacy: true,
      isReply: true,
      replyNodes: mapped.replyNodes ?? [],
    };
  }

  const target = itemThreadTargetUrl(prefix, id);
  const directSigningWallet = input.walletAddress?.trim() || undefined;
  let ownerWallet = input.ownerWallet?.trim() || directSigningWallet;

  const buildAppContext = (wallet?: string): Record<string, string> | undefined => {
    const ctx: Record<string, string> = {};
    if (cleanAuthorLabel) ctx.authorUsername = cleanAuthorLabel;
    if (wallet) ctx.ownerWallet = wallet;
    return Object.keys(ctx).length > 0 ? ctx : undefined;
  };

  let signed: CanonicalCommentV1 | null = null;
  let posted: PostedCommentResult | null = null;
  let authorWalletUsed = directSigningWallet || ownerWallet || "";
  let usedDelegatedSession = false;

  // Prefer silent ephemeral Ed25519 delegated session keys (zero wallet popups, even with Phantom linked).
  if (input.ownerId && (input.accessToken || input.getAccessToken)) {
    const attemptSessionPost = async () => {
      const session = await getOrCreateWebDelegatedSession(tokenProvider, input.ownerId!, {
        baseUrl: getCommentProtocolApiBase(),
      });
      if (!session) return false;
      const appContext = buildAppContext(ownerWallet);
      const candidateSigned = await signWebCommentPayload({
        session,
        target,
        body: input.body,
        parent: cleanParentId,
        client: "topnews-web",
        ...(appContext ? { app_context: appContext } : {}),
      });
      const candidatePosted = (await client.postComment({
        comment: candidateSigned,
        parentId: cleanParentId,
        accessToken: session.sessionToken,
      })) as PostedCommentResult;
      signed = candidateSigned;
      posted = candidatePosted;
      authorWalletUsed = session.pubkey;
      usedDelegatedSession = true;
      return true;
    };

    try {
      await attemptSessionPost();
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 401) {
        // Delegated session expired or was revoked — clear and mint a fresh key once.
        clearWebDelegatedSession();
        await attemptSessionPost();
      } else {
        throw err;
      }
    }
  }

  // Fallback to direct wallet signing if delegated session minting is unavailable.
  // L-V3-8: Only use `directSigningWallet` (live connected wallet) directly; otherwise invoke
  // `ensureWallet()` rather than attempting to sign with a disconnected `linked` ownerWallet.
  if (!signed || !posted) {
    const fallbackWallet =
      directSigningWallet ||
      (input.ensureWallet ? (await input.ensureWallet().catch(() => null))?.trim() || undefined : undefined);
    if (!fallbackWallet || !input.signMessage) {
      throw new Error("Could not initialize signing session. Please sign in again.");
    }
    if (!ownerWallet) {
      ownerWallet = fallbackWallet;
    }
    const appContext = buildAppContext(ownerWallet);
    const unsigned = await buildUnsignedCommentAsync({
      author: fallbackWallet,
      target,
      body: input.body,
      parent: cleanParentId,
      client: "topnews-web",
      ...(appContext ? { app_context: appContext } : {}),
    });
    const message = await buildSignatureMessageAsync(unsigned);
    const signature = await input.signMessage(message, fallbackWallet);
    signed = attachSignature(unsigned, signature);
    const freshToken = await resolveFreshAccessToken();
    try {
      posted = (await client.postComment({
        comment: signed,
        parentId: cleanParentId,
        accessToken: freshToken,
      })) as PostedCommentResult;
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 401 && input.getAccessToken) {
        const retriedToken = await resolveFreshAccessToken();
        posted = (await client.postComment({
          comment: signed,
          parentId: cleanParentId,
          accessToken: retriedToken,
        })) as PostedCommentResult;
      } else {
        throw err;
      }
    }
    authorWalletUsed = fallbackWallet;
  }

  // Cache the signed comment locally for the Watchdog + Solana Force-Include Escape Hatch.
  void recordWatchdogPost({
    id: posted.id,
    targetHash: posted.targetHash || signed.target_hash,
    pathPrefix: prefix,
    itemId: id,
    bodyPreview: signed.body.slice(0, 140),
    postedAt: Date.now(),
    signedComment: signed,
  });

  invalidateAllCachedFeeds();
  invalidateCachedItemThread(prefix, id);

  // Fire Railway cache-invalidation + Humanity gate recording + notifications asynchronously
  // so posting a comment returns to the UI immediately after Comment Protocol L1 accepts it.
  const postedCommentId = posted.id;
  const signedBody = signed.body;
  const hasMention = /@[A-Za-z0-9_.-]{2,32}/.test(signedBody);
  void (async () => {
    const sideEffectToken = await resolveFreshAccessToken();
    if (sideEffectToken) {
      void apiFetch("/users/me/comment-gate/record", {
        method: "POST",
        token: sideEffectToken,
        json: {
          itemId: id,
          commentId: postedCommentId,
          category: resolvedCategory,
          pathPrefix: prefix,
        },
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            humanVerification?: HumanityVerificationStatus;
          } | null;
          if (data?.humanVerification) {
            emitHumanityStatusUpdate(data.humanVerification);
          }
        })
        .catch(() => {
          /* counter update is best-effort */
        });

      if (input.parentId || input.parentAuthor || input.parentAuthorWallet || hasMention) {
        void (async () => {
          try {
            let parentAuthor = input.parentAuthor ?? null;
            let parentAuthorWallet = input.parentAuthorWallet ?? null;
            if (input.parentId && !parentAuthor && !parentAuthorWallet) {
              const parentNode = (await createReadClient()
                .fetchComment(input.parentId)
                .catch(() => null)) as ProtocolCommentNode | null;
              if (parentNode) {
                parentAuthor = parentNode.authorUsername ?? null;
                parentAuthorWallet =
                  parentNode.authorOwnerWallet ?? parentNode.authorWallet ?? null;
              }
            }
            await apiFetch("/notifications/comment-activity", {
              method: "POST",
              token: sideEffectToken,
              json: {
                commentId: postedCommentId,
                body: signedBody,
                itemId: id,
                pathPrefix: prefix,
                parentAuthor,
                parentAuthorWallet,
              },
            });
          } catch {
            /* notification dispatch is best-effort */
          }
        })();
      }
    }

    if (!usedDelegatedSession && input.signTransaction && authorWalletUsed) {
      void import("./profile")
        .then(({ ensureOnChainProfile }) =>
          ensureOnChainProfile({
            wallet: authorWalletUsed,
            signTransaction: input.signTransaction!,
            accessToken: sideEffectToken,
          }),
        )
        .catch(() => {
          /* profile creation is best-effort */
        });
    }
  })();

  const resolvedArweaveUrl = safeArweaveUrl(posted.arweaveTxId, posted.arweaveUrl);
  const localVerification = await verifyCommentLocally(
    {
      id: posted.id,
      appId: TOPNEWS_APP_ID,
      body: signed.body,
      authorWallet: authorWalletUsed,
      parentId: cleanParentId,
      targetHash: posted.targetHash || signed.target_hash,
      cid: posted.cid,
      cidHash: posted.cidHash,
      signature: signed.signature,
      nonce: signed.nonce,
      client: signed.client,
      signedCreatedAt: signed.created_at,
      createdAt: signed.created_at,
      arweaveTxId: posted.arweaveTxId ?? null,
      source: posted.source ?? "api",
    },
    { expectedTargetHash: posted.targetHash || signed.target_hash, appId: TOPNEWS_APP_ID },
  );

  const resolvedOwnerWallet = ownerWallet || (!usedDelegatedSession ? authorWalletUsed : undefined);

  return {
    _id: posted.id,
    cid: posted.cid,
    cidHash: posted.cidHash,
    parentId: cleanParentId,
    targetHash: posted.targetHash || signed.target_hash,
    signature: signed.signature,
    nonce: signed.nonce,
    client: signed.client,
    signedCreatedAt: signed.created_at,
    contentAddressed: posted.contentAddressed ?? isContentAddressedCommentId(posted.id),
    arweaveTxId: posted.arweaveTxId ?? null,
    arweaveUrl: resolvedArweaveUrl,
    source: posted.source ?? "api",
    localVerification,
    author: cleanAuthorLabel || (resolvedOwnerWallet || authorWalletUsed).slice(0, 8),
    hasCanonicalAuthor: Boolean(cleanAuthorLabel),
    comment: signed.body,
    createdAt: signed.created_at,
    points: 0,
    replies: [],
    replyNodes: [],
    item: id,
    category: resolvedCategory,
    authorWallet: authorWalletUsed,
    signerPubkey: authorWalletUsed,
    authorOwnerWallet: resolvedOwnerWallet,
  };
}

export async function votePrivateBoardComment(
  commentId: string,
  isUpvote: boolean,
  accessToken: string,
  opts?: { isReply?: boolean },
): Promise<void> {
  if (!isValidCommentId(commentId)) {
    throw new Error("Invalid commentId");
  }
  const cleanId = commentId.trim();
  const resource = opts?.isReply ? "replies" : "comments";
  const action = isUpvote ? "upVote" : "downVote";
  const res = await apiFetch(`/${resource}/${action}/${encodeURIComponent(cleanId)}`, {
    method: "PUT",
    token: accessToken,
    json: {},
  });
  if (!res.ok) {
    throw new Error(await extractApiError(res, `Private board vote failed (${res.status})`));
  }
}

export async function voteComment(
  commentId: string,
  isUpvote: boolean,
  accessToken: string,
  opts?: {
    cid?: string;
    ownerId?: string | null;
    getAccessToken?: () => Promise<string | null>;
    category?: string | null;
    pathPrefix?: string | null;
    isReply?: boolean;
  },
): Promise<void> {
  if (!isValidCommentId(commentId)) {
    throw new Error("Invalid commentId");
  }
  if (isPrivateHeadlineBoard(opts?.category, opts?.pathPrefix)) {
    await votePrivateBoardComment(commentId, isUpvote, accessToken, {
      isReply: Boolean(opts?.isReply),
    });
    return;
  }
  const cleanId = commentId.trim();
  // C-4: TopNews UI has upvote + unvote (retract); never cast a -1 downvote on unvote.
  const voteType: "up" | "retract" = isUpvote ? "up" : "retract";
  const value: 1 | 0 = isUpvote ? 1 : 0;
  const ownerId = opts?.ownerId ?? null;
  const tokenProvider = opts?.getAccessToken ?? (async () => accessToken);

  // M6: Always resolve CID from the canonical Comment Protocol client before signing —
  // never trust a custom indexer override for the CID hash in signed votes.
  let cid = opts?.cid?.trim() || "";
  if (!cid && ownerId) {
    const node = await client.fetchComment(cleanId).catch(() => null);
    cid = node?.cid?.trim() || "";
  }

  if (cid && ownerId) {
    const commentCidHash = await sha256HexAsync(cid);
    const attemptSignedVote = async () => {
      const session = await getOrCreateWebDelegatedSession(tokenProvider, ownerId, {
        baseUrl: getCommentProtocolApiBase(),
      });
      if (!session) return false;
      const signedVote = signWebVotePayload({
        session,
        commentId: cleanId,
        commentCidHash,
        value,
        client: "topnews-web",
      });
      await client.voteComment(cleanId, voteType, session.sessionToken, signedVote);
      return true;
    };

    try {
      const sentSigned = await attemptSignedVote();
      if (sentSigned) return;
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 401) {
        // Delegated session expired or was revoked — clear and mint a fresh key once.
        clearWebDelegatedSession();
        const retried = await attemptSignedVote();
        if (retried) return;
      } else {
        throw err;
      }
    }
  }

  // H6: Always refresh Privy Bearer token before fallback voting instead of reusing a stale token.
  const freshToken = (await tokenProvider().catch(() => null)) || accessToken;
  try {
    await client.voteComment(cleanId, voteType, freshToken);
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401 && opts?.getAccessToken) {
      const retriedToken = await tokenProvider().catch(() => null);
      if (retriedToken && retriedToken !== freshToken) {
        await client.voteComment(cleanId, voteType, retriedToken);
        return;
      }
    }
    throw err;
  }
}

const MAX_HEADLINE_CACHE_ENTRIES = 500;
const HEADLINE_HIT_TTL_MS = 10 * 60_000;
const HEADLINE_MISS_TTL_MS = 30_000;
const DELETE_SCHEMA = "delete.v1";
const DELETE_SIGNATURE_DOMAIN = "COMMENT_PROTOCOL_DELETE_V1";

type HeadlineCacheEntry = {
  value: { id: string; cid: string } | null;
  expiresAt: number;
};

/**
 * Bounded TTL cache keyed by normalized headline target URL (`headlineTargetUrl(...).id`) ->
 * `{ id, cid }` (or `null` for 30s on verified author miss) so headline upvotes avoid redundant
 * lookups without unbounded memory growth or permanent `null` poisoning.
 */
export const MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES = 500;
const headlineProtocolCache = new Map<string, HeadlineCacheEntry>();

function readHeadlineCache(targetId: string): { hit: true; value: { id: string; cid: string } | null } | { hit: false } {
  const entry = headlineProtocolCache.get(targetId);
  if (!entry) return { hit: false };
  if (entry.expiresAt <= Date.now()) {
    headlineProtocolCache.delete(targetId);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function writeHeadlineCache(targetId: string, value: { id: string; cid: string } | null): void {
  if (headlineProtocolCache.has(targetId)) {
    headlineProtocolCache.delete(targetId);
  }
  const cap = Math.min(MAX_HEADLINE_CACHE_ENTRIES, MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES);
  while (headlineProtocolCache.size >= cap) {
    const oldestKey = headlineProtocolCache.keys().next().value;
    if (oldestKey === undefined) break;
    headlineProtocolCache.delete(oldestKey);
  }
  headlineProtocolCache.set(targetId, {
    value,
    expiresAt: Date.now() + (value ? HEADLINE_HIT_TTL_MS : HEADLINE_MISS_TTL_MS),
  });
}

export function clearHeadlineProtocolCache(): void {
  headlineProtocolCache.clear();
}

export function getHeadlineProtocolCacheSize(): number {
  return headlineProtocolCache.size;
}

export function evictHeadlineProtocolCache(pathPrefix: string, itemId: string): void {
  const cleanItemId = itemId.trim();
  if (!cleanItemId || !pathPrefix) return;
  try {
    const target = headlineTargetUrl(pathPrefix, cleanItemId);
    headlineProtocolCache.delete(target.id);
  } catch {
    /* ignore invalid itemId */
  }
}

function buildHeadlineBody(title: string, url?: string | null, text?: string | null): string {
  const parts: string[] = [];
  const cleanTitle = title.trim();
  const cleanUrl = (url ?? "").trim();
  const cleanText = (text ?? "").trim();
  if (cleanTitle) parts.push(cleanTitle);
  if (cleanUrl) parts.push(cleanUrl);
  if (cleanText) parts.push(cleanText);
  const joined = parts.join("\n\n").trim();
  return joined.length > MAX_BODY_LENGTH ? joined.slice(0, MAX_BODY_LENGTH) : joined;
}

/**
 * Publishes a TopNews headline submission as a first-class signed `comment.v1` object on
 * Comment Protocol (`client: "topnews-headline"`, target `<origin><pathPrefix>/headline/<itemId>`)
 * using the silent ephemeral delegated session key (zero wallet popups), then registers the
 * server-attested `(protocolCommentId, protocolCommentCid)` on `TopNews-API`.
 *
 * Strictly skips NFT-gated private boards (`a-rich-mans-news`). Non-blocking / fail-open.
 */
export async function postHeadlineComment(input: {
  itemId: string;
  pathPrefix: string;
  categoryKey: string;
  title: string;
  url?: string | null;
  text?: string | null;
  authorLabel?: string | null;
  authorUsername?: string | null;
  ownerWallet?: string | null;
  ownerId?: string | null;
  accessToken?: string | null;
  getAccessToken?: () => Promise<string | null>;
}): Promise<{ id: string; cid: string; targetHash: string } | null> {
  if (
    isPrivateHeadlineBoard(input.categoryKey, input.pathPrefix) ||
    isGatedRichMansCategoryOrPath(input.categoryKey, input.pathPrefix)
  ) {
    return null;
  }
  const cleanItemId = input.itemId.trim();
  const body = buildHeadlineBody(input.title, input.url, input.text);
  if (!cleanItemId || !body || !input.ownerId) return null;

  let target: ReturnType<typeof headlineTargetUrl>;
  try {
    target = headlineTargetUrl(input.pathPrefix, cleanItemId);
  } catch {
    return null;
  }
  const tokenProvider = input.getAccessToken ?? (async () => input.accessToken ?? null);
  const cleanUrl = (input.url ?? "").trim();
  const cleanAuthor = (input.authorUsername ?? input.authorLabel ?? "").trim();
  const cleanWallet = (input.ownerWallet ?? "").trim();
  const appContext: Record<string, string> = {
    kind: "headline",
    category: input.categoryKey,
    itemId: cleanItemId,
    ...(cleanUrl ? { url: cleanUrl.slice(0, 512) } : {}),
    ...(cleanAuthor ? { authorUsername: cleanAuthor } : {}),
    ...(cleanWallet ? { ownerWallet: cleanWallet } : {}),
  };

  const anchorHeadlineOnApi = async (commentId: string, commentCid: string): Promise<boolean> => {
    const initialToken = (await tokenProvider().catch(() => null)) || input.accessToken || null;
    if (!initialToken || !commentId || !commentCid) return false;
    const postAnchor = (token: string) =>
      apiFetch(`/items/${encodeURIComponent(cleanItemId)}/protocol-anchor`, {
        method: "POST",
        token,
        json: {
          protocolCommentId: commentId,
          protocolCommentCid: commentCid,
        },
      });
    try {
      const res = await postAnchor(initialToken);
      if (res.ok) return true;
      if (res.status === 401 && input.getAccessToken) {
        const refreshed = await tokenProvider().catch(() => null);
        if (refreshed && refreshed !== initialToken) {
          const retryRes = await postAnchor(refreshed);
          return retryRes.ok;
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  const attemptSessionPost = async () => {
    const session = await getOrCreateWebDelegatedSession(tokenProvider, input.ownerId!, {
      baseUrl: getCommentProtocolApiBase(),
    });
    if (!session) return null;
    const signed = await signWebCommentPayload({
      session,
      target,
      body,
      parent: null,
      client: HEADLINE_COMMENT_CLIENT,
      app_context: appContext,
    });
    const posted = await client.postComment({
      comment: signed,
      parentId: null,
      accessToken: session.sessionToken,
    });
    const anchored = await anchorHeadlineOnApi(posted.id, posted.cid);
    if (anchored && posted.id && posted.cid) {
      writeHeadlineCache(target.id, { id: posted.id, cid: posted.cid });
    }
    return posted;
  };

  try {
    return await attemptSessionPost();
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401) {
      try {
        clearWebDelegatedSession();
        return await attemptSessionPost();
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function resolveHeadlineAnchorFromThread(
  target: ReturnType<typeof headlineTargetUrl>,
  expectedAuthorUsername?: string | null,
): Promise<{ id: string; cid: string } | null> {
  const expectedAuthor = (expectedAuthorUsername ?? "").trim().toLowerCase();
  // Fail closed: never resolve an unattested headline from public threads without an expected author username.
  if (!expectedAuthor) {
    return null;
  }
  const hash = await computeTargetHashAsync(target.type, target.id);
  const oldestClient = buildThreadReadClient(getCommentProtocolApiBase(), { sort: "oldest" });
  const nodes = (await oldestClient.fetchThread(hash, TOPNEWS_APP_ID)) as ProtocolCommentNode[];
  const headlineNode =
    nodes.find((n) => {
      if (n.client !== HEADLINE_COMMENT_CLIENT || !n.id || !n.cid) return false;
      const nodeAuthor = (
        n.authorUsername ??
        n.authorUser?.username ??
        ""
      )
        .trim()
        .toLowerCase();
      return Boolean(nodeAuthor && nodeAuthor === expectedAuthor);
    }) ?? null;
  if (!headlineNode) {
    return null;
  }
  return { id: headlineNode.id, cid: headlineNode.cid };
}

/**
 * Mirrors a TopNews headline upvote/unvote as a signed `vote.v1` action strictly against a
 * server-attested `(protocolCommentId, protocolCommentCid)` anchor (or an entry cached locally
 * from this user's own anchored `postHeadlineComment` call, or an author-verified oldest root
 * when `expectedAuthorUsername` is provided).
 *
 * Strictly skips private boards (`a-rich-mans-news`) and silently no-ops for unattested headlines.
 */
export async function voteHeadlineComment(input: {
  itemId: string;
  pathPrefix: string;
  categoryKey?: string | null;
  isUpvote: boolean;
  accessToken: string;
  ownerId?: string | null;
  protocolCommentId?: string | null;
  protocolCommentCid?: string | null;
  expectedAuthorUsername?: string | null;
  getAccessToken?: () => Promise<string | null>;
}): Promise<void> {
  if (
    isPrivateHeadlineBoard(input.categoryKey, input.pathPrefix) ||
    isGatedRichMansCategoryOrPath(input.categoryKey, input.pathPrefix)
  ) {
    return;
  }
  const cleanItemId = input.itemId.trim();
  if (!cleanItemId || !input.pathPrefix || !input.accessToken) return;

  let target: ReturnType<typeof headlineTargetUrl>;
  try {
    target = headlineTargetUrl(input.pathPrefix, cleanItemId);
  } catch {
    return;
  }

  let entry: { id: string; cid: string } | null = null;
  const attestedId = (input.protocolCommentId ?? "").trim();
  const attestedCid = (input.protocolCommentCid ?? "").trim();
  if (attestedId && attestedCid && isValidCommentId(attestedId)) {
    entry = { id: attestedId, cid: attestedCid };
    writeHeadlineCache(target.id, entry);
  } else {
    const cached = readHeadlineCache(target.id);
    if (cached.hit) {
      entry = cached.value;
    } else if ((input.expectedAuthorUsername ?? "").trim()) {
      try {
        entry = await resolveHeadlineAnchorFromThread(target, input.expectedAuthorUsername);
        if (entry) {
          writeHeadlineCache(target.id, entry);
        }
      } catch {
        return;
      }
    }
  }

  if (!entry) return;

  try {
    await voteComment(entry.id, input.isUpvote, input.accessToken, {
      cid: entry.cid,
      ownerId: input.ownerId ?? null,
      getAccessToken: input.getAccessToken,
    });
  } catch {
    /* fail-open: self-votes, duplicate votes, or transient errors never affect TopNews UX */
  }
}

/**
 * Evicts any cached headline protocol anchor and best-effort signs a `delete.v1` tombstone on
 * Comment Protocol when the author deletes a headline on TopNews.
 */
export async function deleteHeadlineComment(input: {
  itemId: string;
  pathPrefix: string;
  categoryKey?: string | null;
  protocolCommentId?: string | null;
  protocolCommentCid?: string | null;
  expectedAuthorUsername?: string | null;
  ownerId?: string | null;
  accessToken?: string | null;
  getAccessToken?: () => Promise<string | null>;
}): Promise<void> {
  const cleanItemId = input.itemId.trim();
  if (!cleanItemId || !input.pathPrefix) return;

  let target: ReturnType<typeof headlineTargetUrl>;
  try {
    target = headlineTargetUrl(input.pathPrefix, cleanItemId);
  } catch {
    return;
  }

  const cachedBeforeEvict = readHeadlineCache(target.id);
  headlineProtocolCache.delete(target.id);

  if (isPrivateHeadlineBoard(input.categoryKey, input.pathPrefix)) return;
  if (!input.ownerId) return;

  let entry: { id: string; cid: string } | null = null;
  const attestedId = (input.protocolCommentId ?? "").trim();
  const attestedCid = (input.protocolCommentCid ?? "").trim();
  if (attestedId && attestedCid && isValidCommentId(attestedId)) {
    entry = { id: attestedId, cid: attestedCid };
  } else if (cachedBeforeEvict.hit && cachedBeforeEvict.value) {
    entry = cachedBeforeEvict.value;
  } else if ((input.expectedAuthorUsername ?? "").trim()) {
    entry = await resolveHeadlineAnchorFromThread(
      target,
      input.expectedAuthorUsername,
    ).catch(() => null);
  }
  if (!entry) return;

  const tokenProvider = input.getAccessToken ?? (async () => input.accessToken ?? null);
  const sendSignedDelete = async () => {
    const session = await getOrCreateWebDelegatedSession(tokenProvider, input.ownerId!, {
      baseUrl: getCommentProtocolApiBase(),
    });
    if (!session) return;
    const commentCidHash = await sha256HexAsync(entry!.cid);
    const createdAt = new Date().toISOString();
    const nonce = generateNonceBrowser();
    const message = [
      DELETE_SIGNATURE_DOMAIN,
      DELETE_SCHEMA,
      session.pubkey,
      entry!.id,
      commentCidHash,
      createdAt,
      nonce,
      HEADLINE_COMMENT_CLIENT,
    ].join("\n");
    const signature = signWebSessionMessage(session, message);
    const signedDelete = {
      protocol: PROTOCOL_NAME,
      schema: DELETE_SCHEMA,
      author: session.pubkey,
      comment_id: entry!.id,
      comment_cid_hash: commentCidHash,
      created_at: createdAt,
      nonce,
      client: HEADLINE_COMMENT_CLIENT,
      signature,
    };
    const base = getCommentProtocolApiBase().replace(/\/+$/, "");
    const res = await noStoreFetch(`${base}/api/v1/comment/${encodeURIComponent(entry!.id)}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify({ signedDelete }),
    });
    if (res.status === 401) {
      throw Object.assign(new Error("Unauthorized"), { status: 401 });
    }
  };

  try {
    await sendSignedDelete();
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401) {
      clearWebDelegatedSession();
      await sendSignedDelete().catch(() => {
        /* fail-open */
      });
    }
  }
}

export function normalizeRecentProtocolRow(
  raw: unknown,
  fallbackCategory: string,
): LegacyComment | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if ("body" in rec || ("id" in rec && !("_id" in rec))) {
    const node = raw as ProtocolCommentNode;
    if (!node.id) return null;
    return protocolNodeToLegacyComment(node, node.categoryTag ?? fallbackCategory);
  }
  const legacy = raw as Partial<LegacyComment> & {
    authorOwnerWallet?: string;
    signerPubkey?: string;
    authorHumanityVerified?: boolean;
    authorOg69Verified?: boolean;
    authorStreakDays?: number;
    authorReputationUsdc?: number;
  };
  const id = typeof legacy._id === "string" ? legacy._id.trim() : "";
  if (!id) return null;
  const signerPubkey = (legacy.signerPubkey ?? legacy.authorWallet ?? "").trim() || undefined;
  const ownerWallet = legacy.authorOwnerWallet?.trim() || undefined;
  const author =
    (typeof legacy.author === "string" && legacy.author.trim()) ||
    (ownerWallet || signerPubkey || "").slice(0, 8);
  const humanityVerified =
    typeof legacy.humanityVerified === "boolean"
      ? legacy.humanityVerified
      : typeof legacy.authorHumanityVerified === "boolean"
        ? legacy.authorHumanityVerified
        : undefined;
  const og69Verified =
    typeof legacy.og69Verified === "boolean"
      ? legacy.og69Verified
      : typeof legacy.authorOg69Verified === "boolean"
        ? legacy.authorOg69Verified
        : undefined;
  const streakDays =
    typeof legacy.streakDays === "number" && Number.isFinite(legacy.streakDays)
      ? legacy.streakDays
      : typeof legacy.authorStreakDays === "number" && Number.isFinite(legacy.authorStreakDays)
        ? legacy.authorStreakDays
        : undefined;
  const reputationUsdc =
    typeof legacy.reputationUsdc === "number" && Number.isFinite(legacy.reputationUsdc)
      ? legacy.reputationUsdc
      : typeof legacy.authorReputationUsdc === "number" &&
          Number.isFinite(legacy.authorReputationUsdc)
        ? legacy.authorReputationUsdc
        : undefined;
  const normalizedReplyNodes = Array.isArray(legacy.replyNodes)
    ? legacy.replyNodes
        .map((r) => normalizeRecentProtocolRow(r, String(legacy.category ?? fallbackCategory)))
        .filter((r): r is LegacyComment => Boolean(r))
    : undefined;
  return {
    ...legacy,
    _id: id,
    author,
    comment: String(legacy.comment ?? ""),
    createdAt: String(legacy.createdAt ?? ""),
    points: Number(legacy.points ?? 0),
    replies: Array.isArray(legacy.replies) ? legacy.replies : [],
    item: String(legacy.item ?? ""),
    category: String(legacy.category ?? fallbackCategory),
    contentAddressed: legacy.contentAddressed ?? isContentAddressedCommentId(id),
    arweaveUrl: safeArweaveUrl(legacy.arweaveTxId, legacy.arweaveUrl),
    authorWallet: signerPubkey,
    signerPubkey,
    authorOwnerWallet: ownerWallet,
    ...(humanityVerified !== undefined ? { humanityVerified } : {}),
    ...(og69Verified !== undefined ? { og69Verified } : {}),
    ...(streakDays !== undefined ? { streakDays } : {}),
    ...(reputationUsdc !== undefined ? { reputationUsdc } : {}),
    ...(normalizedReplyNodes !== undefined ? { replyNodes: normalizedReplyNodes } : {}),
    hasCanonicalAuthor:
      legacy.hasCanonicalAuthor ??
      Boolean(author && (!signerPubkey || author !== signerPubkey.slice(0, 8))),
  };
}

function collectLocalVerificationsRecursive(
  nodes: LegacyComment[],
  map: Map<string, LegacyComment["localVerification"]>,
): void {
  for (const c of nodes) {
    if (c._id && c.localVerification) {
      map.set(c._id, c.localVerification);
    }
    if (Array.isArray(c.replyNodes) && c.replyNodes.length > 0) {
      collectLocalVerificationsRecursive(c.replyNodes, map);
    }
  }
}

function attachLocalVerificationsRecursive(
  nodes: LegacyComment[],
  map: Map<string, LegacyComment["localVerification"]>,
): LegacyComment[] {
  return nodes.map((c) => {
    const nextReplies = Array.isArray(c.replyNodes)
      ? attachLocalVerificationsRecursive(c.replyNodes, map)
      : c.replyNodes;
    return {
      ...c,
      localVerification: map.get(c._id) ?? c.localVerification,
      ...(nextReplies !== c.replyNodes ? { replyNodes: nextReplies } : {}),
    };
  });
}

export type RecentCommentsPageMeta = {
  protocolCount: number;
  legacyCount: number;
  hasMore: boolean;
};

export async function fetchRecentComments(
  categoryKey: string,
  page: number,
  accessToken?: string | null,
  opts?: {
    legacyPage?: number;
    onMeta?: (meta: RecentCommentsPageMeta) => void;
    onPartialComments?: (comments: LegacyComment[]) => void;
  },
): Promise<LegacyComment[]> {
  const safePage = Math.max(0, Math.floor(page || 0));

  // H-V3-1: Private `a-rich-mans-news` recent comments NEVER call public Comment Protocol.
  if (isPrivateHeadlineBoard(categoryKey)) {
    const legacyPage = Math.max(0, Math.floor(opts?.legacyPage ?? safePage));
    const privateComments = await apiFetch("/comments/comments/newest/pages/cat", {
      method: "PUT",
      token: accessToken,
      json: { pageNumber: legacyPage, cat: PRIVATE_TOPNEWS_BOARD },
    })
      .then((res) => (res.ok ? (res.json() as Promise<LegacyApiCommentRow[]>) : []))
      .then((rows) =>
        Array.isArray(rows)
          ? rows
              .filter((r) => r && (r._id || r.id))
              .map((r) => mapLegacyRow(r, PRIVATE_TOPNEWS_BOARD, String(r.item ?? ""), false))
          : [],
      )
      .catch(() => [] as LegacyComment[]);

    privateComments.sort(
      (a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""),
    );
    if (privateComments.length > 0) {
      opts?.onPartialComments?.(privateComments);
    }
    opts?.onMeta?.({
      protocolCount: 0,
      legacyCount: privateComments.length,
      hasMore: privateComments.length >= RECENT_COMMENTS_PAGE_SIZE,
    });

    return enrichCommentsWithAuthors(privateComments, false);
  }

  const readClient = createReadClient();

  let prefetchedRaw: unknown[] | null = null;
  if (safePage === 0 && !loadCustomIndexerOrigin() && typeof window !== "undefined") {
    const win = window as Window & {
      __tnPrefetchRecentComments?: {
        category?: string;
        page?: number;
        at?: number;
        promise?: Promise<unknown[] | null>;
      };
    };
    const slot = win.__tnPrefetchRecentComments;
    if (slot) {
      const isFresh = !slot.at || Date.now() - slot.at <= BOOT_PREFETCH_TTL_MS;
      if (!isFresh) {
        delete win.__tnPrefetchRecentComments;
      } else if (
        slot.page === 0 &&
        slot.category?.toLowerCase() === categoryKey.toLowerCase() &&
        slot.promise
      ) {
        delete win.__tnPrefetchRecentComments;
        prefetchedRaw = await slot.promise.catch(() => null);
      }
    }
  }

  const protocolComments = await (prefetchedRaw
    ? Promise.resolve(prefetchedRaw)
    : readClient.fetchRecentComments({
        appId: TOPNEWS_APP_ID,
        category: categoryKey,
        // M-1: Comment Protocol /recent is strictly 1-indexed (page=1 -> offset 0).
        page: safePage + 1,
        limit: RECENT_COMMENTS_PAGE_SIZE,
      }))
    .then((rows) =>
      Array.isArray(rows)
        ? rows
            .map((row) => normalizeRecentProtocolRow(row, categoryKey))
            .filter((c): c is LegacyComment => Boolean(c))
        : [],
    )
    .catch(() => [] as LegacyComment[]);

  // Only merge legacy Postgres comments once the protocol feed has fewer than a full page
  // so newer protocol comments and older legacy comments do not drift across pages.
  let legacyComments: LegacyComment[] = [];
  if (protocolComments.length < RECENT_COMMENTS_PAGE_SIZE) {
    const legacyPage = Math.max(0, Math.floor(opts?.legacyPage ?? safePage));
    legacyComments = await apiFetch("/comments/comments/newest/pages/cat", {
      method: "PUT",
      token: accessToken,
      json: { pageNumber: legacyPage, cat: categoryKey },
    })
      .then((res) => (res.ok ? (res.json() as Promise<LegacyApiCommentRow[]>) : []))
      .then((rows) =>
        Array.isArray(rows)
          ? rows
              .filter((r) => r && (r._id || r.id))
              .map((r) => mapLegacyRow(r, categoryKey, String(r.item ?? "")))
          : [],
      )
      .catch(() => []);
  }

  const seen = new Set<string>();
  const merged: LegacyComment[] = [];
  for (const c of [...protocolComments, ...legacyComments]) {
    if (!c._id || seen.has(c._id)) continue;
    seen.add(c._id);
    merged.push(c);
  }
  merged.sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""));

  // Paint comments immediately before waiting on badge enrichment & cryptographic verification
  // so /crypto/comments never stalls showing a lone "Next" link.
  if (merged.length > 0) {
    opts?.onPartialComments?.(merged);
  }
  opts?.onMeta?.({
    protocolCount: protocolComments.length,
    legacyCount: legacyComments.length,
    hasMore:
      merged.length > 0 &&
      (protocolComments.length >= RECENT_COMMENTS_PAGE_SIZE ||
        legacyComments.length >= RECENT_COMMENTS_PAGE_SIZE),
  });

  if (merged.length === 0) return [];

  const [enriched, verified] = await Promise.all([
    enrichCommentsWithAuthors(merged, false),
    verifyLegacyCommentTreeLocally(merged),
  ]);
  // M-13: Preserve `localVerification` recursively on both root comments and nested `replyNodes`.
  const verifyById = new Map<string, LegacyComment["localVerification"]>();
  collectLocalVerificationsRecursive(verified, verifyById);
  return attachLocalVerificationsRecursive(enriched, verifyById);
}

export async function fetchSingleComment(
  commentId: string,
  opts?: { category?: string; itemId?: string; accessToken?: string | null; isReply?: boolean },
): Promise<LegacyComment | null> {
  if (!isValidCommentId(commentId)) return null;
  const cleanId = commentId.trim();
  const fallbackCategory = opts?.category ?? getCategoryKey();
  // H-18: Never fall back to stale localStorage("selectedItem") for protocol comments.
  const fallbackItemId = opts?.itemId ?? "";

  const fetchLegacyFallback = async (): Promise<LegacyComment | null> => {
    const targetCategory = isPrivateHeadlineBoard(fallbackCategory)
      ? PRIVATE_TOPNEWS_BOARD
      : fallbackCategory;
    const legacyList = opts?.isReply
      ? await fetchLegacyRepliesByIds([cleanId], targetCategory, fallbackItemId, opts?.accessToken)
      : await fetchLegacyCommentsByIds([cleanId], targetCategory, fallbackItemId, opts?.accessToken);
    const legacy = legacyList[0] ?? null;
    if (legacy) {
      const [enriched] = await enrichCommentsWithAuthors([legacy], false);
      return enriched ?? legacy;
    }
    if (!opts?.isReply) {
      const replyFallback = await fetchLegacyRepliesByIds(
        [cleanId],
        targetCategory,
        fallbackItemId,
        opts?.accessToken,
      );
      if (replyFallback[0]) {
        const [enriched] = await enrichCommentsWithAuthors([replyFallback[0]], false);
        return enriched ?? replyFallback[0];
      }
    }
    return null;
  };

  // H-V3-1: Private `a-rich-mans-news` single comment/reply lookups NEVER call public Comment Protocol.
  if (isPrivateHeadlineBoard(fallbackCategory)) {
    return fetchLegacyFallback();
  }
  try {
    const node = (await createReadClient().fetchComment(cleanId)) as ProtocolCommentNode;
    const mapped = protocolNodeToLegacyComment(
      node,
      node.categoryTag ?? fallbackCategory,
      fallbackItemId,
    );
    const [enriched] = await enrichCommentsWithAuthors([mapped], false);
    const [verified] = await verifyLegacyCommentTreeLocally([enriched ?? mapped]);
    return verified ?? enriched ?? mapped;
  } catch {
    // Fallback to legacy Postgres comments or replies tables when not found on Comment Protocol.
    return fetchLegacyFallback();
  }
}

export async function fetchCommentProof(commentId: string): Promise<ProtocolCommentProof | null> {
  if (!isValidCommentId(commentId)) return null;
  try {
    return (await createReadClient().fetchCommentProof(commentId.trim())) as ProtocolCommentProof;
  } catch {
    return null;
  }
}

export async function prepareForceIncludeComment(input: {
  comment: CanonicalCommentV1;
  feePayer?: string | null;
}): Promise<ForceIncludePrepareResponse> {
  const prep = (await client.prepareForceInclude({
    kind: "comment",
    appId: TOPNEWS_APP_ID,
    comment: input.comment,
    feePayer: input.feePayer,
  })) as ForceIncludePrepareResponse;
  if (!prep?.memoText) {
    throw new Error("Force-include prepare returned an empty memo payload");
  }
  return prep;
}

export async function ingestForceIncludeTx(
  txSignature: string,
): Promise<ForceIncludeIngestResponse> {
  const res = await client.ingestForceInclude(txSignature);
  if (!res?.ok) {
    throw new Error("Force-include ingest failed");
  }
  return res;
}

export { client as protocolClient };
