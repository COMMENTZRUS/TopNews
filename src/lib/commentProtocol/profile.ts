import type { Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase } from "./constants";

const RPC =
  import.meta.env.VITE_SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const DISALLOWED_TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/**
 * Sanity-check server-prepared on-chain profile creation tx before signing:
 * ensure no SOL transfers or SPL token instructions are smuggled into the tx,
 * and that the tx actually references the expected profile PDA.
 */
function verifyPreparedProfileTransaction(
  tx: Transaction,
  wallet: string,
  expectedProfilePda: string,
): void {
  if (tx.feePayer && tx.feePayer.toBase58() !== wallet) {
    throw new Error("Profile tx fee payer does not match connected wallet");
  }
  if (!tx.instructions || tx.instructions.length === 0 || tx.instructions.length > 5) {
    throw new Error("Unexpected instruction count in profile creation transaction");
  }

  let referencesPda = false;
  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();
    if (DISALLOWED_TOKEN_PROGRAMS.has(pid)) {
      throw new Error("Token program instructions are not permitted in profile creation");
    }
    if (pid === SYSTEM_PROGRAM_ID) {
      throw new Error("Direct SystemProgram instructions are not permitted in profile creation");
    }
    if (ix.keys.some((k) => k.pubkey.toBase58() === expectedProfilePda)) {
      referencesPda = true;
    }
  }
  if (!referencesPda) {
    throw new Error("Profile creation tx does not reference expected profile PDA");
  }
}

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
  verifyPreparedProfileTransaction(tx, input.wallet, prepared.profilePda);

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
