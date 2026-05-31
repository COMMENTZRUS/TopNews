import {
  getCommentProtocolApiBase,
  TOPNEWS_APP_ID,
  type CanonicalCommentV1,
} from "./constants";

export type ProtocolCommentNode = {
  id: string;
  authorWallet: string;
  parentId: string | null;
  body: string;
  cid: string;
  score: number;
  upvotes: number;
  downvotes: number;
  commitmentStatus: string;
  createdAt: string;
  replies: ProtocolCommentNode[];
};

export async function fetchProtocolThread(
  targetHash: string,
  appId = TOPNEWS_APP_ID,
): Promise<ProtocolCommentNode[]> {
  const base = getCommentProtocolApiBase();
  const res = await fetch(
    `${base}/api/v1/thread/${encodeURIComponent(targetHash)}?appId=${encodeURIComponent(appId)}`,
  );
  if (!res.ok) throw new Error(`Thread fetch failed (${res.status})`);
  const data = (await res.json()) as { comments?: ProtocolCommentNode[] };
  return data.comments ?? [];
}

export async function postProtocolComment(input: {
  comment: CanonicalCommentV1;
  appId?: string;
  parentId?: string | null;
  accessToken?: string | null;
}): Promise<{ id: string; cid: string; targetHash: string }> {
  const base = getCommentProtocolApiBase();
  const res = await fetch(`${base}/api/v1/comments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(input.accessToken ? { Authorization: `Bearer ${input.accessToken}` } : {}),
    },
    body: JSON.stringify({
      appId: input.appId ?? TOPNEWS_APP_ID,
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
