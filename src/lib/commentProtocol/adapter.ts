import {
  attachSignature,
  buildSignatureMessageAsync,
  buildUnsignedComment,
} from "./canonical-comment";
import {
  CommentProtocolClient,
  flattenProtocolRoots,
  TOPNEWS_APP_ID,
  type LegacyComment,
} from "./constants";
import { computeTargetHash, itemThreadTargetUrl, normalizeUrlTarget } from "./target";
import { ensureOnChainProfile } from "./profile";
import { getApiBase } from "../apiBase";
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
    const res = await fetch(`${getApiBase()}/comments/comments/findbyIds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ comments: cleanIds }),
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
    const res = await fetch(`${getApiBase()}/replies/replies/findbyIds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ replies: cleanIds }),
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
  streakDays?: number;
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
    const res = await fetch(`${getApiBase()}/wallets/author-badges?${params.toString()}`);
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
    const streakDays = Number(info?.streakDays ?? 0);
    const nextReplies = Array.isArray(c.replyNodes)
      ? applyReputationAndSort(c.replyNodes, badgeMap, sortByReputation)
      : c.replyNodes;
    return {
      ...c,
      author: resolvedAuthor,
      reputationUsdc: rep,
      og69Verified,
      streakDays,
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

  const cat = category ?? getCategoryKey();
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

export async function fetchReplyComments(parentId: string): Promise<LegacyComment[]> {
  const node = await client.fetchComment(parentId);
  const category = getCategoryKey();
  const mapped: LegacyComment[] = node.replies.map((r) => ({
    _id: r.id,
    author: r.authorUsername ?? r.authorWallet.slice(0, 8),
    comment: r.body,
    createdAt: r.createdAt,
    points: r.score,
    replies: r.replies.map((x) => x.id),
    item: getItemId(),
    category,
    commitmentStatus: r.commitmentStatus,
    verifiedOnChain: r.verifiedOnChain,
    humanityTier: r.authorHumanityTier,
    onChainBatchId: r.onChainBatchId,
    authorReputation: r.authorReputation,
    authorWallet: r.authorWallet,
  }));
  return enrichCommentsWithAuthors(mapped, false);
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
    this.verifyUrl = opts?.verifyUrl || "/profile?verifyHuman=1#usdc-wallets";
    this.commentCount = opts?.commentCount;
    this.freeCommentLimit = opts?.freeCommentLimit;
  }
}

export function isHumanVerificationError(err: unknown): err is HumanVerificationRequiredError {
  return (
    err instanceof HumanVerificationRequiredError ||
    (err instanceof Error &&
      ((err as { code?: string }).code === "HUMAN_VERIFICATION_REQUIRED" ||
        /human verification required/i.test(err.message)))
  );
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
  const target = itemThreadTargetUrl(prefix, id);

  // Enforce the 100-free-comment human verification gate ($1 USDC wallet deposit) before signing.
  if (input.accessToken) {
    const gateRes = await fetch(`${getApiBase()}/users/me/comment-gate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}` },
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
            "Human verification required after your first 100 comments. Add at least $1.00 USDC to your wallet on your Profile page to continue commenting.",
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
      fetch(`${getApiBase()}/users/me/comment-gate/record`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${input.accessToken}`,
        },
        body: JSON.stringify({
          itemId: id,
          category: getCategoryKey(),
          pathPrefix: prefix,
        }),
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
          await fetch(`${getApiBase()}/notifications/comment-activity`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${input.accessToken}`,
            },
            body: JSON.stringify({
              body: signed.body,
              itemId: id,
              pathPrefix: prefix,
              parentAuthor,
              parentAuthorWallet,
            }),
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
    author: input.authorLabel || input.walletAddress.slice(0, 8),
    comment: signed.body,
    createdAt: signed.created_at,
    points: 0,
    replies: [],
    replyNodes: [],
    item: id,
    category: getCategoryKey(),
    authorWallet: input.walletAddress,
  };
}

export async function voteComment(
  commentId: string,
  isUpvote: boolean,
  accessToken: string,
): Promise<void> {
  await client.voteComment(commentId, isUpvote ? "up" : "down", accessToken);
}

export async function fetchRecentComments(
  categoryKey: string,
  page: number,
  accessToken?: string | null,
): Promise<LegacyComment[]> {
  const [protocolComments, legacyComments] = await Promise.all([
    client.fetchRecentComments({ category: categoryKey, page }).catch(() => []),
    fetch(`${getApiBase()}/comments/comments/newest/pages/cat`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ pageNumber: page || 0, cat: categoryKey }),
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

export async function fetchSingleComment(commentId: string): Promise<LegacyComment | null> {
  try {
    const node = await client.fetchComment(commentId);
    const category = node.categoryTag ?? getCategoryKey();
    const mapped: LegacyComment = {
      _id: node.id,
      author: node.authorUsername ?? node.authorWallet.slice(0, 8),
      comment: node.body,
      createdAt: node.createdAt,
      points: node.score,
      replies: node.replies.map((r) => r.id),
      item: getItemId(),
      category,
      commitmentStatus: node.commitmentStatus,
      verifiedOnChain: node.verifiedOnChain,
      humanityTier: node.authorHumanityTier,
      onChainBatchId: node.onChainBatchId,
      authorReputation: node.authorReputation,
      authorWallet: node.authorWallet,
      categoryTag: node.categoryTag,
      hasActiveStake: node.hasActiveStake,
      commentKind: node.commentKind,
    };
    const [enriched] = await enrichCommentsWithAuthors([mapped], false);
    return enriched ?? mapped;
  } catch {
    return null;
  }
}

export { client as protocolClient };
