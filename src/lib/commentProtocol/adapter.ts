import {
  attachSignature,
  buildSignatureMessageAsync,
  buildUnsignedComment,
} from "./canonical-comment";
import {
  CommentProtocolClient,
  flattenProtocolRoots,
  protocolNodeToLegacyComment,
  TOPNEWS_APP_ID,
  type EarnedEmojiBadge,
  type LegacyComment,
} from "./constants";
import { computeTargetHash, itemThreadTargetUrl, normalizeUrlTarget, sha256Hex } from "./target";
import { ensureOnChainProfile } from "./profile";
import {
  clearWebDelegatedSession,
  getOrCreateWebDelegatedSession,
  signWebVotePayload,
} from "./webSessionKey";
import { apiFetch } from "../apiClient";
import { categoryKeyForPathPrefix } from "../categoryInstances";
import { invalidateAllCachedFeeds } from "../feedPrefetch";
import type { ThreadFilter, ThreadSort } from "./thread-options";
import type { Transaction } from "@solana/web3.js";

export type { LegacyComment };

const client = new CommentProtocolClient();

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

async function fetchLegacyCommentsByIds(
  commentIds: string[],
  category: string,
  itemId: string,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const cleanIds = commentIds.map((x) => String(x || "").trim()).filter(Boolean);
  if (cleanIds.length === 0) return [];
  try {
    const res = await apiFetch("/comments/comments/findbyIds", {
      method: "POST",
      token: accessToken,
      json: { comments: cleanIds },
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
}

export async function fetchLegacyRepliesByIds(
  replyIds: string[],
  category?: string,
  itemId?: string,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const cleanIds = replyIds.map((x) => String(x || "").trim()).filter(Boolean);
  if (cleanIds.length === 0) return [];
  try {
    const res = await apiFetch("/replies/replies/findbyIds", {
      method: "POST",
      token: accessToken,
      json: { replies: cleanIds },
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as LegacyApiCommentRow[];
    if (!Array.isArray(rows)) return [];
    const cat = category ?? getCategoryKey();
    const resolvedItem = itemId ?? getItemId();
    return rows
      .filter((r) => r && (r._id || r.id))
      .map((r) => mapLegacyRow(r, cat, resolvedItem));
  } catch {
    return [];
  }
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

  const fetchProtocolComments = async (): Promise<LegacyComment[]> => {
    try {
      const target = itemThreadTargetUrl(prefix, id);
      const targetHash = await computeTargetHash(target.type, target.id);
      let tree = await client.fetchThread(targetHash, TOPNEWS_APP_ID, threadOpts);

      // Also check historical toptop.network target hash if no comments exist yet under topnews.network.
      if (tree.length === 0 && target.id.includes("://topnews.network")) {
        const legacyTargetUrl = normalizeUrlTarget(`https://toptop.network${prefix}/item/${id}`);
        const legacyHash = await computeTargetHash("url", legacyTargetUrl);
        tree = await client.fetchThread(legacyHash, TOPNEWS_APP_ID, threadOpts).catch(() => []);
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

  return enrichCommentsWithAuthors(merged, threadOpts.sort === "reputation");
}

export class HumanVerificationRequiredError extends Error {
  readonly code = "HUMAN_VERIFICATION_REQUIRED";
  readonly verifyUrl: string;
  readonly commentCount?: number;
  readonly freeCommentLimit?: number;

  constructor(
    message: string,
    opts?: { verifyUrl?: string; commentCount?: number; freeCommentLimit?: number },
  ) {
    super(message);
    this.name = "HumanVerificationRequiredError";
    this.verifyUrl = opts?.verifyUrl || "/profile?verifyHuman=1#humanity-verification";
    this.commentCount = opts?.commentCount;
    this.freeCommentLimit = opts?.freeCommentLimit;
  }
}

export async function postItemComment(input: {
  body: string;
  pathPrefix?: string;
  itemId?: string;
  parentId?: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  signMessage: (message: string, address: string) => Promise<string>;
  walletAddress: string;
  authorLabel?: string;
  accessToken?: string | null;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
}): Promise<LegacyComment> {
  const prefix = input.pathPrefix ?? getPathPrefix();
  const id = input.itemId ?? getItemId();
  const resolvedCategory = categoryKeyForPathPrefix(prefix);
  const target = itemThreadTargetUrl(prefix, id);

  // Enforce the 40-free-comment Humanity Protocol hand scan verification gate before signing.
  if (input.accessToken) {
    const gateRes = await apiFetch("/users/me/comment-gate", {
      method: "POST",
      token: input.accessToken,
    }).catch(() => null);
    if (gateRes && gateRes.status === 403) {
      const gateErr = (await gateRes.json().catch(() => null)) as {
        code?: string;
        message?: string;
        verifyUrl?: string;
        commentCount?: number;
        freeCommentLimit?: number;
      } | null;
      if (gateErr?.code === "HUMAN_VERIFICATION_REQUIRED") {
        throw new HumanVerificationRequiredError(
          gateErr.message ||
            "Humanity Protocol hand scan verification is required after your first 40 comments. Verify your palm scan on your Profile page to unlock unlimited commenting.",
          {
            verifyUrl: gateErr.verifyUrl,
            commentCount: gateErr.commentCount,
            freeCommentLimit: gateErr.freeCommentLimit,
          },
        );
      }
    }
  }

  const unsigned = await buildUnsignedComment({
    author: input.walletAddress,
    target,
    body: input.body,
    parent: input.parentId ?? null,
    client: "topnews-web",
  });
  const message = await buildSignatureMessageAsync(unsigned);
  const signature = await input.signMessage(message, input.walletAddress);
  const signed = attachSignature(unsigned, signature);

  const posted = await client.postComment({
    comment: signed,
    parentId: input.parentId ?? null,
    accessToken: input.accessToken,
  });

  invalidateAllCachedFeeds();

  if (input.accessToken) {
    // Wait briefly so Railway clears its comment-count & feed caches before the user navigates back.
    await Promise.race([
      apiFetch("/users/me/comment-gate/record", {
        method: "POST",
        token: input.accessToken,
        json: {
          itemId: id,
          category: resolvedCategory,
          pathPrefix: prefix,
        },
      }).catch(() => {
        /* counter update is best-effort */
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 1200)),
    ]);

    const hasMention = /@[A-Za-z0-9_.-]{2,32}/.test(signed.body);
    if (input.parentId || input.parentAuthor || input.parentAuthorWallet || hasMention) {
      void (async () => {
        try {
          let parentAuthor = input.parentAuthor ?? null;
          let parentAuthorWallet = input.parentAuthorWallet ?? null;
          if (input.parentId && !parentAuthor && !parentAuthorWallet) {
            const parentNode = await client.fetchComment(input.parentId).catch(() => null);
            if (parentNode) {
              parentAuthor = parentNode.authorUsername ?? null;
              parentAuthorWallet = parentNode.authorWallet ?? null;
            }
          }
          await apiFetch("/notifications/comment-activity", {
            method: "POST",
            token: input.accessToken,
            json: {
              body: signed.body,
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

  if (input.signTransaction) {
    void ensureOnChainProfile({
      wallet: input.walletAddress,
      signTransaction: input.signTransaction,
      accessToken: input.accessToken,
    }).catch(() => {
      /* profile creation is best-effort */
    });
  }

  return {
    _id: posted.id,
    cid: posted.cid,
    author: input.authorLabel || input.walletAddress.slice(0, 8),
    comment: signed.body,
    createdAt: signed.created_at,
    points: 0,
    replies: [],
    replyNodes: [],
    item: id,
    category: resolvedCategory,
    authorWallet: input.walletAddress,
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
  const voteType = isUpvote ? "up" : "down";
  const value: 1 | -1 = isUpvote ? 1 : -1;
  const ownerId = opts?.ownerId ?? null;
  const tokenProvider = opts?.getAccessToken ?? (async () => accessToken);

  // Resolve CID for Option 3 `comment_cid_hash = sha256(cid)`.
  let cid = opts?.cid?.trim() || "";
  if (!cid && ownerId) {
    const node = await client.fetchComment(commentId).catch(() => null);
    cid = node?.cid?.trim() || "";
  }

  if (cid && ownerId) {
    const commentCidHash = await sha256Hex(cid);
    const attemptSignedVote = async () => {
      const session = await getOrCreateWebDelegatedSession(tokenProvider, ownerId);
      if (!session) return false;
      const signedVote = await signWebVotePayload({
        session,
        commentId,
        commentCidHash,
        value,
        client: "topnews-web",
      });
      await client.voteComment(commentId, voteType, session.sessionToken, signedVote);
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
  await client.voteComment(commentId, voteType, accessToken);
}

export async function fetchRecentComments(
  categoryKey: string,
  page: number,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const [protocolComments, legacyComments] = await Promise.all([
    client.fetchRecentComments({ category: categoryKey, page }).catch(() => []),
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
  return enrichCommentsWithAuthors(merged, false);
}

export async function fetchSingleComment(
  commentId: string,
  opts?: { category?: string; itemId?: string; accessToken?: string | null; isReply?: boolean },
): Promise<LegacyComment | null> {
  const fallbackCategory = opts?.category ?? getCategoryKey();
  const fallbackItemId = opts?.itemId ?? getItemId();
  try {
    const node = await client.fetchComment(commentId);
    const mapped = protocolNodeToLegacyComment(
      node,
      node.categoryTag ?? fallbackCategory,
      fallbackItemId,
    );
    const [enriched] = await enrichCommentsWithAuthors([mapped], false);
    return enriched ?? mapped;
  } catch {
    // Fallback to legacy Postgres comments or replies tables when not found on Comment Protocol.
    const legacyList = opts?.isReply
      ? await fetchLegacyRepliesByIds([commentId], fallbackCategory, fallbackItemId, opts?.accessToken)
      : await fetchLegacyCommentsByIds([commentId], fallbackCategory, fallbackItemId, opts?.accessToken);
    const legacy = legacyList[0] ?? null;
    if (legacy) {
      const [enriched] = await enrichCommentsWithAuthors([legacy], false);
      return enriched ?? legacy;
    }
    if (!opts?.isReply) {
      const replyFallback = await fetchLegacyRepliesByIds(
        [commentId],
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

export { client as protocolClient };
