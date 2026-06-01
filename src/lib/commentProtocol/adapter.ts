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
import { computeTargetHash, itemThreadTargetUrl } from "./target";
import { ensureOnChainProfile } from "./profile";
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

export async function fetchItemThreadComments(
  pathPrefix?: string,
  itemId?: string,
  category?: string,
  opts?: { sort?: ThreadSort; filter?: ThreadFilter },
): Promise<LegacyComment[]> {
  const prefix = pathPrefix ?? getPathPrefix();
  const id = itemId ?? getItemId();
  if (!id) return [];

  const target = itemThreadTargetUrl(prefix, id);
  const targetHash = await computeTargetHash(target.type, target.id);
  const tree = await client.fetchThread(targetHash, TOPNEWS_APP_ID, {
    sort: opts?.sort ?? "reputation",
    filter: opts?.filter ?? "all",
  });
  return flattenProtocolRoots(tree, category ?? getCategoryKey()).map((c) => ({
    ...c,
    item: id,
    category: category ?? getCategoryKey(),
  }));
}

export async function fetchReplyComments(parentId: string): Promise<LegacyComment[]> {
  const node = await client.fetchComment(parentId);
  const category = getCategoryKey();
  return node.replies.map((r) => ({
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
}

export async function postItemComment(input: {
  body: string;
  pathPrefix?: string;
  itemId?: string;
  parentId?: string | null;
  signMessage: (message: string, address: string) => Promise<string>;
  walletAddress: string;
  accessToken?: string | null;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
}): Promise<void> {
  const prefix = input.pathPrefix ?? getPathPrefix();
  const id = input.itemId ?? getItemId();
  const target = itemThreadTargetUrl(prefix, id);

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

  await client.postComment({
    comment: signed,
    parentId: input.parentId ?? null,
    accessToken: input.accessToken,
  });

  if (input.signTransaction) {
    void ensureOnChainProfile({
      wallet: input.walletAddress,
      signTransaction: input.signTransaction,
      accessToken: input.accessToken,
    }).catch(() => {
      /* profile creation is best-effort */
    });
  }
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
): Promise<LegacyComment[]> {
  return client.fetchRecentComments({ category: categoryKey, page });
}

export async function fetchSingleComment(commentId: string): Promise<LegacyComment | null> {
  try {
    const node = await client.fetchComment(commentId);
    const category = node.categoryTag ?? getCategoryKey();
    return {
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
  } catch {
    return null;
  }
}

export { client as protocolClient };
