import type { PublicKey, Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase, getCommentProtocolProgramId } from "./constants";
import { confirmSolanaSignatureHttp, getSolanaRpcEndpoint } from "../solanaRpc";

const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";

const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;
const MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS = 5_000_000n;
const MAX_PRIORITY_FEE_LAMPORTS = 10_000_000n; // 0.01 SOL

function readU32LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 4) throw new Error("Truncated ComputeBudget instruction data");
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function readU64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) throw new Error("Truncated ComputeBudget instruction data");
  let val = 0n;
  for (let i = 7; i >= 0; i--) {
    val = (val << 8n) | BigInt(buf[offset + i]);
  }
  return val;
}

/**
 * Strictly validate server-prepared on-chain profile creation tx before signing:
 * - feePayer matches connected wallet
 * - strict program allowlist (Comment Protocol program ID + ComputeBudget only)
 * - at most 1 (and at least 1) non-ComputeBudget profile instruction
 * - priority fees capped <= 0.01 SOL
 * - profile instruction references both expectedProfilePda and wallet signer
 */
function verifyPreparedProfileTransaction(
  tx: Transaction,
  wallet: string,
  expectedProfilePda: PublicKey,
  allowedCommentProtocolProgramId: string | null,
): void {
  if (!allowedCommentProtocolProgramId) {
    throw new Error(
      "Comment Protocol program ID is not configured; refusing to sign unverified profile transaction",
    );
  }
  if (!tx.feePayer || tx.feePayer.toBase58() !== wallet) {
    throw new Error("Profile tx fee payer missing or does not match connected wallet");
  }
  if (!tx.instructions || tx.instructions.length === 0 || tx.instructions.length > 5) {
    throw new Error("Unexpected instruction count in profile creation transaction");
  }

  let computeUnitLimit = 200_000n;
  let computeUnitPrice = 0n;
  let profileInstructionCount = 0;
  let referencesPda = false;
  let referencesWalletSigner = false;

  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();
    if (pid === COMPUTE_BUDGET_PROGRAM_ID) {
      if (!ix.data || ix.data.length === 0) {
        throw new Error("Empty ComputeBudget instruction in profile creation");
      }
      const opcode = ix.data[0];
      if (opcode === 1) {
        if (ix.data.length !== 5) {
          throw new Error("Invalid RequestHeapFrame instruction in profile creation");
        }
      } else if (opcode === 2) {
        if (ix.data.length !== 5) {
          throw new Error("Invalid SetComputeUnitLimit instruction in profile creation");
        }
        const units = readU32LE(ix.data, 1);
        if (units === 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
          throw new Error("Compute unit limit exceeds safe cap");
        }
        computeUnitLimit = BigInt(units);
      } else if (opcode === 3) {
        if (ix.data.length !== 9) {
          throw new Error("Invalid SetComputeUnitPrice instruction in profile creation");
        }
        const microLamports = readU64LE(ix.data, 1);
        if (microLamports > MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS) {
          throw new Error("Priority fee rate exceeds safe cap");
        }
        computeUnitPrice = microLamports;
      } else {
        throw new Error(`Disallowed ComputeBudget instruction opcode: ${opcode}`);
      }
      continue;
    }

    if (pid !== allowedCommentProtocolProgramId) {
      throw new Error(`Disallowed program in profile creation transaction: ${pid}`);
    }

    profileInstructionCount += 1;
    if (profileInstructionCount > 1) {
      throw new Error("Profile creation tx must contain at most 1 Comment Protocol instruction");
    }

    if (ix.keys.some((k) => k.pubkey.equals(expectedProfilePda))) {
      referencesPda = true;
    }
    if (ix.keys.some((k) => k.pubkey.toBase58() === wallet && k.isSigner)) {
      referencesWalletSigner = true;
    }
  }

  const totalPriorityFeeLamports = (computeUnitLimit * computeUnitPrice) / 1_000_000n;
  if (totalPriorityFeeLamports > MAX_PRIORITY_FEE_LAMPORTS) {
    throw new Error("Total priority fee exceeds safe cap");
  }

  if (profileInstructionCount !== 1 || !referencesPda || !referencesWalletSigner) {
    throw new Error(
      "Profile creation tx must include 1 allowlisted instruction referencing the expected profile PDA and signer wallet",
    );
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
  const allowedProgramId = getCommentProtocolProgramId();
  if (!allowedProgramId) {
    return;
  }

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

  const { Connection, PublicKey, Transaction: SolanaTransaction } = await import("@solana/web3.js");
  if (!prepared.profilePda || typeof prepared.profilePda !== "string") {
    throw new Error("Missing expected profile PDA");
  }
  let expectedPdaPk: PublicKey;
  try {
    expectedPdaPk = new PublicKey(prepared.profilePda.trim());
  } catch {
    throw new Error("Invalid expected profile PDA");
  }
  if (expectedPdaPk.toBase58() !== prepared.profilePda.trim()) {
    throw new Error("Non-canonical profile PDA encoding");
  }
  const tx = SolanaTransaction.from(Buffer.from(prepared.transaction, "base64"));
  verifyPreparedProfileTransaction(tx, input.wallet, expectedPdaPk, allowedProgramId);

  const signed = await input.signTransaction(tx);
  const connection = new Connection(getSolanaRpcEndpoint(), "confirmed");
  const sig = await connection.sendRawTransaction(signed.serialize());
  await confirmSolanaSignatureHttp(connection, sig, "confirmed");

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
