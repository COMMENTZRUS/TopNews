import type { Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase } from "./constants";

const RPC =
  import.meta.env.VITE_SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const ALLOWED_TIP_PROGRAM_IDS = new Set([
  "11111111111111111111111111111111", // System Program
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token Program
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022 Program
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // Associated Token Account Program
  "ComputeBudget111111111111111111111111111111", // Compute Budget
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", // Memo v2
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", // Memo v1
]);

const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const SPL_TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

function readU64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) throw new Error("Truncated instruction data");
  let val = 0n;
  for (let i = 7; i >= 0; i--) {
    val = (val << 8n) | BigInt(buf[offset + i]);
  }
  return val;
}

function readU32LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 4) throw new Error("Truncated instruction data");
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Verify a server-prepared Solana tip transaction client-side before signing
 * so a compromised/MITM'd API cannot substitute a wallet-draining transaction.
 */
function verifyPreparedTipTransaction(
  tx: Transaction,
  expected: { fromWallet: string; recipientWallet: string; mint: TipMint; amount: number },
): void {
  if (tx.feePayer && tx.feePayer.toBase58() !== expected.fromWallet) {
    throw new Error("Transaction fee payer does not match connected wallet");
  }
  if (!tx.instructions || tx.instructions.length === 0 || tx.instructions.length > 6) {
    throw new Error("Unexpected instruction count in tip transaction");
  }

  let totalSolLamports = 0n;
  let totalTokenUnits = 0n;
  const maxSolLamports = BigInt(Math.ceil(expected.amount * 1_000_000_000)) + 5_000n;
  const maxUsdcUnits = BigInt(Math.ceil(expected.amount * 1_000_000)) + 1n;

  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();
    if (!ALLOWED_TIP_PROGRAM_IDS.has(pid)) {
      throw new Error(`Disallowed program in tip transaction: ${pid}`);
    }

    if (pid === SYSTEM_PROGRAM_ID) {
      const opcode = readU32LE(ix.data, 0);
      // SystemInstruction::Transfer === 2
      if (opcode !== 2) {
        throw new Error(`Unexpected SystemProgram instruction opcode: ${opcode}`);
      }
      const fromKey = ix.keys[0]?.pubkey.toBase58();
      const toKey = ix.keys[1]?.pubkey.toBase58();
      if (fromKey !== expected.fromWallet) {
        throw new Error("Transfer source does not match connected wallet");
      }
      if (toKey !== expected.recipientWallet) {
        throw new Error("Transfer recipient does not match comment author wallet");
      }
      totalSolLamports += readU64LE(ix.data, 4);
    } else if (SPL_TOKEN_PROGRAMS.has(pid)) {
      const opcode = ix.data[0];
      // SPL Token Transfer === 3, TransferChecked === 12
      if (opcode !== 3 && opcode !== 12) {
        throw new Error(`Disallowed SPL Token instruction opcode: ${opcode}`);
      }
      totalTokenUnits += readU64LE(ix.data, 1);
    }
  }

  if (expected.mint === "SOL") {
    if (totalSolLamports <= 0n || totalSolLamports > maxSolLamports) {
      throw new Error("SOL tip amount exceeds requested value");
    }
    if (totalTokenUnits > 0n) {
      throw new Error("Unexpected token transfer inside SOL tip transaction");
    }
  } else {
    if (totalSolLamports > 0n) {
      throw new Error("Unexpected SOL transfer inside USDC tip transaction");
    }
    if (totalTokenUnits <= 0n || totalTokenUnits > maxUsdcUnits) {
      throw new Error("USDC tip amount exceeds requested value");
    }
  }
}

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
  const [tipInfo, prepRes] = await Promise.all([
    fetchCommentTipInfo(input.commentId),
    fetch(`${base}/api/v1/comment/${encodeURIComponent(input.commentId)}/tip/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromWallet: input.fromWallet,
        mint: input.mint,
        amount: input.amount,
      }),
    }),
  ]);
  if (!prepRes.ok) {
    const err = (await prepRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `Tip prepare failed (${prepRes.status})`);
  }
  if (!tipInfo?.recipientWallet) {
    throw new Error("Could not verify tip recipient wallet");
  }

  const prepared = (await prepRes.json()) as { transaction: string };
  const { Connection, Transaction: SolanaTransaction } = await import("@solana/web3.js");
  const tx = SolanaTransaction.from(Buffer.from(prepared.transaction, "base64"));

  verifyPreparedTipTransaction(tx, {
    fromWallet: input.fromWallet,
    recipientWallet: tipInfo.recipientWallet,
    mint: input.mint,
    amount: input.amount,
  });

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
