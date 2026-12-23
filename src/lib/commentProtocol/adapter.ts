import {
  CommentProtocolClient,
  TOPNEWS_APP_ID,
  attachSignature,
  buildSignatureMessageAsync,
  buildUnsignedCommentAsync,
  clearWebDelegatedSession,
  computeTargetHashAsync,
  getOrCreateWebDelegatedSession,
  isContentAddressedCommentId,
  normalizeUrlTarget,
  recordWatchdogPost,
  sha256HexAsync,
  signWebCommentPayload,
  signWebVotePayload,
  verifyCommentLocally,
  type CanonicalCommentV1,
} from "@commentzrus/protocol-sdk/browser";
import {
  flattenProtocolRoots,
  getCommentProtocolApiBase,
  isValidCommentId,
  itemThreadTargetUrl,
  loadCustomIndexerOrigin,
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
import { ensureOnChainProfile } from "./profile";
import { apiFetch } from "../apiClient";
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

/**
 * Read-only endpoints (`/api/v1/thread/:targetHash`, `/api/v1/comment/:commentId`,
 * `/api/v1/comment/:commentId/proof`) respect the optional user-configured
 * self-hosted community indexer override validated via `@commentzrus/protocol-sdk/browser`.
 */
function createReadClient(threadOpts?: { sort?: string; filter?: string }): CommentProtocolClient {
  const customOrigin = loadCustomIndexerOrigin();
  const baseUrl = customOrigin ?? getCommentProtocolApiBase();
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
        const qs = extra.toString();
        if (qs) {
          url = `${url}${url.includes("?") ? "&" : "?"}${qs}`;
        }
      }
      return fetch(url, { ...init, cache: "no-store" });
    },
  });
}

async function verifyLegacyCommentTreeLocally(
  nodes: LegacyComment[],
  expectedTargetHash?: string,
): Promise<LegacyComment[]> {
  return Promise.all(
    nodes.map(async (c) => {
      const nextReplies = Array.isArray(c.replyNodes)
        ? await verifyLegacyCommentTreeLocally(c.replyNodes, expectedTargetHash)
        : c.replyNodes;
      if (c.isLegacy) {
        return nextReplies ? { ...c, replyNodes: nextReplies } : c;
      }
      const hasExplicitLeafHash = Boolean(c.leafHash);
      const localVerification = await verifyCommentLocally(
        {
          id: c._id,
          appId: TOPNEWS_APP_ID,
          body: c.comment,
          authorWallet: c.authorWallet,
          parentId: c.parentId ?? null,
          targetHash: c.targetHash,
          cidHash: hasExplicitLeafHash ? c.cidHash : undefined,
          signature: c.signature,
          nonce: c.nonce,
          client: c.client,
          signedCreatedAt: c.signedCreatedAt,
          createdAt: c.createdAt,
          merkleRoot: c.merkleRoot,
          leafHash: c.leafHash ?? c.cidHash,
          leafIndex: c.leafIndex,
          merkleProof: c.merkleProof,
          arweaveTxId: c.arweaveTxId,
          source: c.source,
        },
        expectedTargetHash
          ? { expectedTargetHash, appId: TOPNEWS_APP_ID }
          : { appId: TOPNEWS_APP_ID },
      );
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
): LegacyComment {
  const rawReplies = Array.isArray(row.replies) ? row.replies : [];
  const replyIds: string[] = [];
  const replyNodes: LegacyComment[] = [];

  for (const r of rawReplies) {
    if (typeof r === "string") {
      replyIds.push(r);
    } else if (r && typeof r === "object") {
      const mapped = mapLegacyRow(r, row.category || fallbackCategory, row.item || fallbackItemId);
      replyIds.push(mapped._id);
      replyNodes.push(mapped);
    }
  }

  return {
    _id: String(row._id ?? row.id ?? ""),
    author: String(row.author ?? ""),
    comment: String(row.comment ?? row.reply ?? ""),
    createdAt: String(row.createdAt ?? ""),
    points: Number(row.points ?? 0),
    replies: replyIds,
    ...(replyNodes.length > 0 ? { replyNodes } : {}),
    item: String(row.item ?? fallbackItemId),
    category: String(row.category ?? fallbackCategory),
    isLegacy: true,
  };
}

const LEGACY_COMMENTS_BATCH_SIZE = 100;
const LEGACY_REPLIES_BATCH_SIZE = 50;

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
          .map((r) => mapLegacyRow(r, cat, resolvedItem));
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
    if (c.authorWallet?.trim()) walletsOut.add(c.authorWallet.trim());
    if (Array.isArray(c.replyNodes) && c.replyNodes.length > 0) {
      collectAuthorsAndWallets(c.replyNodes, usernamesOut, walletsOut);
    }
  }
}

type AuthorBadgeInfo = {
  username?: string;
  reputationUsdc: number;
  og69Verified: boolean;
  humanityVerified?: boolean;
  streakDays?: number;
  badges?: EarnedEmojiBadge[];
};

async function fetchAuthorBadges(
  usernames: string[],
  wallets: string[] = [],
): Promise<Record<string, AuthorBadgeInfo>> {
  const cleanUsernames = Array.from(new Set(usernames.map((u) => u.trim()).filter(Boolean))).slice(
    0,
    100,
  );
  const cleanWallets = Array.from(new Set(wallets.map((w) => w.trim()).filter(Boolean))).slice(
    0,
    100,
  );
  if (cleanUsernames.length === 0 && cleanWallets.length === 0) return {};
  try {
    const params = new URLSearchParams();
    if (cleanUsernames.length > 0) params.set("usernames", cleanUsernames.join(","));
    if (cleanWallets.length > 0) params.set("wallets", cleanWallets.join(","));
    const res = await apiFetch(`/wallets/author-badges?${params.toString()}`);
    if (!res.ok) return {};
    const data = (await res.json()) as Record<string, AuthorBadgeInfo> | null;
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function applyReputationAndSort(
  nodes: LegacyComment[],
  badgeMap: Record<string, AuthorBadgeInfo>,
  sortByReputation: boolean,
): LegacyComment[] {
  const mapped = nodes.map((c) => {
    const walletKey = c.authorWallet?.trim() || "";
    const info =
      (walletKey ? badgeMap[walletKey] : undefined) ??
      badgeMap[c.author] ??
      (walletKey.length >= 8 ? badgeMap[walletKey.slice(0, 8)] : undefined);
    const resolvedAuthor = info?.username?.trim() || c.author;
    const rep = Number(info?.reputationUsdc ?? 0);
    const og69Verified = Boolean(info?.og69Verified);
    const humanityVerified = Boolean(info?.humanityVerified);
    const streakDays = Number(info?.streakDays ?? 0);
    const authorBadges = Array.isArray(info?.badges) ? info.badges : undefined;
    const nextReplies = Array.isArray(c.replyNodes)
      ? applyReputationAndSort(c.replyNodes, badgeMap, sortByReputation)
      : c.replyNodes;
    return {
      ...c,
      author: resolvedAuthor,
      reputationUsdc: rep,
      og69Verified,
      humanityVerified,
      streakDays,
      ...(authorBadges && authorBadges.length > 0 ? { authorBadges } : {}),
      ...(nextReplies ? { replyNodes: nextReplies } : {}),
    };
  });

  if (!sortByReputation) return mapped;

  return mapped.sort((a, b) => {
    const scoreA = (a.points ?? 0) + (a.reputationUsdc ?? 0);
    const scoreB = (b.points ?? 0) + (b.reputationUsdc ?? 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "");
  });
}

async function enrichCommentsWithAuthors(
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

export async function fetchItemThreadComments(
  pathPrefix?: string,
  itemId?: string,
  category?: string,
  opts?: { sort?: ThreadSort; filter?: ThreadFilter },
  legacyCommentIds?: string[],
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const prefix = pathPrefix ?? getPathPrefix();
  const id = itemId ?? getItemId();
  if (!id) return [];

  const cat = category ?? categoryKeyForPathPrefix(prefix);
  const threadOpts = {
    sort: opts?.sort ?? "reputation",
    filter: opts?.filter ?? "all",
  };

  let activeTargetHash: string | undefined;

  const fetchProtocolComments = async (): Promise<LegacyComment[]> => {
    try {
      const readClient = createReadClient(threadOpts);
      const target = itemThreadTargetUrl(prefix, id);
      const targetHash = await computeTargetHashAsync(target.type, target.id);
      activeTargetHash = targetHash;
      let tree = (await readClient.fetchThread(targetHash, TOPNEWS_APP_ID)) as ProtocolCommentNode[];

      // Also check historical toptop.network target hash if no comments exist yet under topnews.network.
      if (tree.length === 0 && target.id.includes("://topnews.network")) {
        const legacyTargetUrl = normalizeUrlTarget(`https://toptop.network${prefix}/item/${id}`);
        const legacyHash = await computeTargetHashAsync("url", legacyTargetUrl);
        tree = (await readClient
          .fetchThread(legacyHash, TOPNEWS_APP_ID)
          .catch(() => [])) as ProtocolCommentNode[];
        if (tree.length > 0) {
          activeTargetHash = legacyHash;
        }
      }

      return flattenProtocolRoots(tree, cat, id);
    } catch {
      return [];
    }
  };

  const shouldFetchLegacy =
    Array.isArray(legacyCommentIds) &&
    legacyCommentIds.length > 0 &&
    threadOpts.filter !== "verified_human";

  const [protocolList, legacyList] = await Promise.all([
    fetchProtocolComments(),
    shouldFetchLegacy
      ? fetchLegacyCommentsByIds(legacyCommentIds, cat, id, accessToken)
      : Promise.resolve([]),
  ]);

  const merged: LegacyComment[] = [];
  const seen = new Set<string>();
  for (const c of [...protocolList, ...legacyList]) {
    if (!c._id || seen.has(c._id)) continue;
    seen.add(c._id);
    merged.push(c);
  }

  if (merged.length === 0) return [];

  const enriched = await enrichCommentsWithAuthors(merged, threadOpts.sort === "reputation");
  return verifyLegacyCommentTreeLocally(enriched, activeTargetHash);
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
  authorLabel?: string;
  accessToken?: string | null;
  ownerId?: string | null;
  getAccessToken?: () => Promise<string | null>;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
}): Promise<LegacyComment> {
  const prefix = input.pathPrefix ?? getPathPrefix();
  const id = input.itemId ?? getItemId();
  const resolvedCategory = categoryKeyForPathPrefix(prefix);
  const target = itemThreadTargetUrl(prefix, id);

  const cleanParentId =
    input.parentId && isValidCommentId(input.parentId) ? input.parentId.trim() : null;

  const tokenProvider = input.getAccessToken ?? (async () => input.accessToken ?? null);

  let signed: CanonicalCommentV1 | null = null;
  let posted: PostedCommentResult | null = null;
  let authorWalletUsed = input.walletAddress?.trim() || "";
  let usedDelegatedSession = false;

  // Prefer silent ephemeral Ed25519 delegated session keys (zero wallet popups, even with Phantom linked).
  if (input.ownerId && (input.accessToken || input.getAccessToken)) {
    const attemptSessionPost = async () => {
      const session = await getOrCreateWebDelegatedSession(tokenProvider, input.ownerId!, {
        baseUrl: getCommentProtocolApiBase(),
      });
      if (!session) return false;
      const candidateSigned = await signWebCommentPayload({
        session,
        target,
        body: input.body,
        parent: cleanParentId,
        client: "topnews-web",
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
  if (!signed || !posted) {
    if (!input.walletAddress || !input.signMessage) {
      throw new Error("Could not initialize signing session. Please sign in again.");
    }
    const unsigned = await buildUnsignedCommentAsync({
      author: input.walletAddress,
      target,
      body: input.body,
      parent: cleanParentId,
      client: "topnews-web",
    });
    const message = await buildSignatureMessageAsync(unsigned);
    const signature = await input.signMessage(message, input.walletAddress);
    signed = attachSignature(unsigned, signature);
    posted = (await client.postComment({
      comment: signed,
      parentId: cleanParentId,
      accessToken: input.accessToken,
    })) as PostedCommentResult;
    authorWalletUsed = input.walletAddress;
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

  if (input.accessToken) {
    // Wait briefly so Railway clears its comment-count & feed caches and returns updated
    // Humanity Protocol prize pool eligibility status.
    await Promise.race([
      apiFetch("/users/me/comment-gate/record", {
        method: "POST",
        token: input.accessToken,
        json: {
          itemId: id,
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
        }),
      new Promise<void>((resolve) => setTimeout(resolve, 1200)),
    ]);

    const signedBody = signed.body;
    const hasMention = /@[A-Za-z0-9_.-]{2,32}/.test(signedBody);
    if (input.parentId || input.parentAuthor || input.parentAuthorWallet || hasMention) {
      void (async () => {
        try {
          let parentAuthor = input.parentAuthor ?? null;
          let parentAuthorWallet = input.parentAuthorWallet ?? null;
          if (input.parentId && !parentAuthor && !parentAuthorWallet) {
            const parentNode = await createReadClient()
              .fetchComment(input.parentId)
              .catch(() => null);
            if (parentNode) {
              parentAuthor = parentNode.authorUsername ?? null;
              parentAuthorWallet = parentNode.authorWallet ?? null;
            }
          }
          await apiFetch("/notifications/comment-activity", {
            method: "POST",
            token: input.accessToken,
            json: {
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

  if (!usedDelegatedSession && input.signTransaction && input.walletAddress) {
    void ensureOnChainProfile({
      wallet: input.walletAddress,
      signTransaction: input.signTransaction,
      accessToken: input.accessToken,
    }).catch(() => {
      /* profile creation is best-effort */
    });
  }

  const resolvedArweaveUrl = safeArweaveUrl(posted.arweaveTxId, posted.arweaveUrl);
  const localVerification = await verifyCommentLocally(
    {
      id: posted.id,
      appId: TOPNEWS_APP_ID,
      body: signed.body,
      authorWallet: authorWalletUsed,
      parentId: cleanParentId,
      targetHash: posted.targetHash || signed.target_hash,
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
    author: input.authorLabel || authorWalletUsed.slice(0, 8),
    comment: signed.body,
    createdAt: signed.created_at,
    points: 0,
    replies: [],
    replyNodes: [],
    item: id,
    category: resolvedCategory,
    authorWallet: authorWalletUsed,
  };
}

export async function voteComment(
  commentId: string,
  isUpvote: boolean,
  accessToken: string,
  opts?: {
    cid?: string;
    ownerId?: string | null;
    getAccessToken?: () => Promise<string | null>;
  },
): Promise<void> {
  if (!isValidCommentId(commentId)) {
    throw new Error("Invalid commentId");
  }
  const cleanId = commentId.trim();
  const voteType = isUpvote ? "up" : "down";
  const value: 1 | -1 = isUpvote ? 1 : -1;
  const ownerId = opts?.ownerId ?? null;
  const tokenProvider = opts?.getAccessToken ?? (async () => accessToken);

  // Resolve CID for Option 3 `comment_cid_hash = sha256(cid)`.
  let cid = opts?.cid?.trim() || "";
  if (!cid && ownerId) {
    const node = await createReadClient().fetchComment(cleanId).catch(() => null);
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

  // Fallback to Privy Bearer token if delegated session minting is unavailable.
  await client.voteComment(cleanId, voteType, accessToken);
}

export async function fetchRecentComments(
  categoryKey: string,
  page: number,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const [protocolComments, legacyComments] = await Promise.all([
    client
      .fetchRecentComments({ appId: TOPNEWS_APP_ID, category: categoryKey, page })
      .then((rows) => rows as LegacyComment[])
      .catch(() => [] as LegacyComment[]),
    apiFetch("/comments/comments/newest/pages/cat", {
      method: "PUT",
      token: accessToken,
      json: { pageNumber: page || 0, cat: categoryKey },
    })
      .then((res) => (res.ok ? (res.json() as Promise<LegacyApiCommentRow[]>) : []))
      .then((rows) =>
        Array.isArray(rows)
          ? rows
              .filter((r) => r && (r._id || r.id))
              .map((r) => mapLegacyRow(r, categoryKey, String(r.item ?? "")))
          : [],
      )
      .catch(() => []),
  ]);

  const seen = new Set<string>();
  const merged: LegacyComment[] = [];
  for (const c of [...protocolComments, ...legacyComments]) {
    if (!c._id || seen.has(c._id)) continue;
    seen.add(c._id);
    merged.push(c);
  }
  merged.sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""));
  const enriched = await enrichCommentsWithAuthors(merged, false);
  return verifyLegacyCommentTreeLocally(enriched);
}

export async function fetchSingleComment(
  commentId: string,
  opts?: { category?: string; itemId?: string; accessToken?: string | null; isReply?: boolean },
): Promise<LegacyComment | null> {
  if (!isValidCommentId(commentId)) return null;
  const cleanId = commentId.trim();
  const fallbackCategory = opts?.category ?? getCategoryKey();
  const fallbackItemId = opts?.itemId ?? getItemId();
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
    const legacyList = opts?.isReply
      ? await fetchLegacyRepliesByIds([cleanId], fallbackCategory, fallbackItemId, opts?.accessToken)
      : await fetchLegacyCommentsByIds([cleanId], fallbackCategory, fallbackItemId, opts?.accessToken);
    const legacy = legacyList[0] ?? null;
    if (legacy) {
      const [enriched] = await enrichCommentsWithAuthors([legacy], false);
      return enriched ?? legacy;
    }
    if (!opts?.isReply) {
      const replyFallback = await fetchLegacyRepliesByIds(
        [cleanId],
        fallbackCategory,
        fallbackItemId,
        opts?.accessToken,
      );
      if (replyFallback[0]) {
        const [enriched] = await enrichCommentsWithAuthors([replyFallback[0]], false);
        return enriched ?? replyFallback[0];
      }
    }
    return null;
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
