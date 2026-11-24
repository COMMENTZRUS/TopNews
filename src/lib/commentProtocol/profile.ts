import type { Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase } from "./constants";

const RPC =
  import.meta.env.VITE_SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

export async function fetchProfileStatus(wallet: string): Promise<{
  onChainProfileExists: boolean;
  profilePda: string | null;
}> {
  const base = getCommentProtocolApiBase();
  const res = await fetch(`${base}/api/v1/profile/${encodeURIComponent(wallet)}`);
  if (!res.ok) return { onChainProfileExists: false, profilePda: null };
  const data = (await res.json()) as {
    onChainProfileExists?: boolean;
    profilePda?: string | null;
  };
  return {
    onChainProfileExists: Boolean(data.onChainProfileExists),
    profilePda: data.profilePda ?? null,
  };
}

export async function ensureOnChainProfile(input: {
  wallet: string;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
  accessToken?: string | null;
}): Promise<void> {
  const status = await fetchProfileStatus(input.wallet);
  if (status.onChainProfileExists) return;

  const base = getCommentProtocolApiBase();
  const prepRes = await fetch(`${base}/api/v1/profile/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet: input.wallet }),
  });
  if (!prepRes.ok) return;

  const prepared = (await prepRes.json()) as {
    transaction: string;
    profilePda: string;
    profileCidHash: string;
  };

  const { Connection, Transaction: SolanaTransaction } = await import("@solana/web3.js");
  const tx = SolanaTransaction.from(Buffer.from(prepared.transaction, "base64"));
  const signed = await input.signTransaction(tx);
  const connection = new Connection(RPC, "confirmed");
  const sig = await connection.sendRawTransaction(signed.serialize());
  await connection.confirmTransaction(sig, "confirmed");

  if (input.accessToken) {
    await fetch(`${base}/api/v1/profile/prepare`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.accessToken}`,
      },
      body: JSON.stringify({
        wallet: input.wallet,
        action: "confirm",
        txSignature: sig,
        profilePda: prepared.profilePda,
        profileCidHash: prepared.profileCidHash,
      }),
    });
  }
}
