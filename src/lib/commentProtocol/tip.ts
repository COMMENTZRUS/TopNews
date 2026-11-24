import type { Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase } from "./constants";

const RPC =
  import.meta.env.VITE_SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

export type TipMint = "SOL" | "USDC";

export async function fetchCommentTipInfo(commentId: string) {
  const base = getCommentProtocolApiBase();
  const res = await fetch(`${base}/api/v1/comment/${encodeURIComponent(commentId)}/tip`);
  if (!res.ok) return null;
  return (await res.json()) as {
    tippingEnabled: boolean;
    recipientWallet: string;
    tipCount: number;
    supportedMints: TipMint[];
  };
}

export async function sendCommentTip(input: {
  commentId: string;
  fromWallet: string;
  mint: TipMint;
  amount: number;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
  accessToken?: string | null;
}): Promise<string> {
  const base = getCommentProtocolApiBase();
  const prepRes = await fetch(
    `${base}/api/v1/comment/${encodeURIComponent(input.commentId)}/tip/prepare`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromWallet: input.fromWallet,
        mint: input.mint,
        amount: input.amount,
      }),
    },
  );
  if (!prepRes.ok) {
    const err = (await prepRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `Tip prepare failed (${prepRes.status})`);
  }

  const prepared = (await prepRes.json()) as { transaction: string };
  const { Connection, Transaction: SolanaTransaction } = await import("@solana/web3.js");
  const tx = SolanaTransaction.from(Buffer.from(prepared.transaction, "base64"));
  const signed = await input.signTransaction(tx);
  const connection = new Connection(RPC, "confirmed");
  const sig = await connection.sendRawTransaction(signed.serialize());
  await connection.confirmTransaction(sig, "confirmed");

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (input.accessToken) headers.Authorization = `Bearer ${input.accessToken}`;

  await fetch(`${base}/api/v1/comment/${encodeURIComponent(input.commentId)}/tip/prepare`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      fromWallet: input.fromWallet,
      mint: input.mint,
      amount: input.amount,
      action: "confirm",
      txSignature: sig,
    }),
  });

  return sig;
}
