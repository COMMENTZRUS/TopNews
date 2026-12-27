import { PublicKey, type Transaction } from "@solana/web3.js";
import { getCommentProtocolApiBase } from "./constants";
import {
  confirmSolanaSignatureHttp,
  getSolanaConnectionConfig,
  getSolanaRpcEndpoint,
} from "../solanaRpc";

export const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
export const CANONICAL_COMMENT_PROTOCOL_PROGRAM_ID =
  "3ft8KQ6hA98SdfH3j8RDVpfpFCHpzoZn4zsVRUzVaPdY";
/**
 * Exact 8-byte Anchor instruction discriminator for `global:create_user_profile`:
 * `sha256("global:create_user_profile").slice(0, 8)` = `0x09d68eb8994132ae`.
 */
export const CREATE_PROFILE_DISCRIMINATOR = new Uint8Array([
  0x09, 0xd6, 0x8e, 0xb8, 0x99, 0x41, 0x32, 0xae,
]);

const DEFAULT_CONFIG_IDS = ["commentzrus-mainnet", "commentzrus-prod"] as const;
const MAX_COMPUTE_BUDGET_INSTRUCTIONS = 2;
const MAX_COMPUTE_UNIT_LIMIT = 400_000;
const MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS = 5_000_000n;
const MAX_PRIORITY_FEE_LAMPORTS = 10_000_000n; // 0.01 SOL

const utf8Encoder = new TextEncoder();

export type VerifyProfileTransactionOptions = {
  programId?: string;
  configId?: string;
};

function labelToBytes32(label: string): Uint8Array {
  const encoded = utf8Encoder.encode(label);
  if (encoded.length === 0 || encoded.length > 32 || encoded.includes(0)) {
    throw new Error(`Invalid Comment Protocol config ID: "${label}"`);
  }
  const out = new Uint8Array(32);
  out.set(encoded, 0);
  return out;
}

export function resolveCommentProtocolProgramId(override?: string | null): PublicKey {
  const envVal = (
    import.meta.env as Record<string, string | undefined> | undefined
  )?.VITE_COMMENT_PROTOCOL_PROGRAM_ID;
  const raw = (override !== undefined ? override : envVal ?? CANONICAL_COMMENT_PROTOCOL_PROGRAM_ID)
    ?.trim();
  if (!raw) {
    throw new Error("Comment Protocol program ID is not configured");
  }
  let pk: PublicKey;
  try {
    pk = new PublicKey(raw);
  } catch {
    throw new Error("Invalid Comment Protocol program ID");
  }
  if (pk.toBase58() !== raw) {
    throw new Error("Non-canonical Comment Protocol program ID encoding");
  }
  if (
    raw === COMPUTE_BUDGET_PROGRAM_ID ||
    raw === "11111111111111111111111111111111" ||
    raw === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" ||
    raw === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ||
    raw === "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
  ) {
    throw new Error("Disallowed Comment Protocol program ID");
  }
  return pk;
}

export function deriveCanonicalProfilePdas(
  walletPk: PublicKey,
  programId: PublicKey,
  configId?: string,
): PublicKey[] {
  const pdas: PublicKey[] = [];
  const seen = new Set<string>();
  const add = (pk: PublicKey) => {
    const key = pk.toBase58();
    if (!seen.has(key)) {
      seen.add(key);
      pdas.push(pk);
    }
  };

  // Canonical 3-seed PDA: ["profile", configPda, wallet] (matches @commentzrus/protocol-sdk findUserProfilePda)
  const envConfigId = (
    import.meta.env as Record<string, string | undefined> | undefined
  )?.VITE_COMMENT_PROTOCOL_CONFIG_ID?.trim();
  const configIds = new Set<string>();
  if (configId?.trim()) {
    configIds.add(configId.trim());
  } else {
    if (envConfigId) configIds.add(envConfigId);
    for (const id of DEFAULT_CONFIG_IDS) configIds.add(id);
  }

  const configPrefix = utf8Encoder.encode("config");
  const profilePrefix = utf8Encoder.encode("profile");
  const walletBytes = walletPk.toBytes();

  for (const cid of configIds) {
    const [configPda] = PublicKey.findProgramAddressSync(
      [configPrefix, labelToBytes32(cid)],
      programId,
    );
    const [profilePda] = PublicKey.findProgramAddressSync(
      [profilePrefix, configPda.toBytes(), walletBytes],
      programId,
    );
    add(profilePda);
  }

  // Direct 2-seed PDA: ["profile", wallet] under the canonical program ID
  const [directProfilePda] = PublicKey.findProgramAddressSync(
    [profilePrefix, walletBytes],
    programId,
  );
  add(directProfilePda);

  return pdas;
}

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
 * - feePayer must equal the connected wallet PublicKey
 * - expectedProfilePda must match a PDA canonically derived from [seed, wallet] under the
 *   allowlisted Comment Protocol program ID
 * - ONLY ComputeBudget (bounded opcodes 2/3, capped limits) and the canonical Comment Protocol
 *   program ID are permitted (strict allowlist; fails closed on invalid or unknown programs)
 */
export function verifyPreparedProfileTransaction(
  tx: Transaction,
  wallet: string,
  expectedProfilePda: PublicKey,
  options?: VerifyProfileTransactionOptions,
): void {
  const cleanWallet = typeof wallet === "string" ? wallet.trim() : "";
  if (!cleanWallet) {
    throw new Error("Missing connected wallet address for profile verification");
  }
  let walletPk: PublicKey;
  try {
    walletPk = new PublicKey(cleanWallet);
  } catch {
    throw new Error("Invalid connected wallet address for profile verification");
  }
  if (walletPk.toBase58() !== cleanWallet) {
    throw new Error("Non-canonical wallet address encoding");
  }

  const programIdPk = resolveCommentProtocolProgramId(options?.programId);
  const allowedProgramId = programIdPk.toBase58();

  if (!tx.feePayer || !tx.feePayer.equals(walletPk)) {
    throw new Error("Profile tx fee payer missing or does not match connected wallet");
  }
  if (!tx.instructions || tx.instructions.length === 0 || tx.instructions.length > 3) {
    throw new Error("Unexpected instruction count in profile creation transaction");
  }

  const validPdas = deriveCanonicalProfilePdas(walletPk, programIdPk, options?.configId);
  if (!validPdas.some((pda) => pda.equals(expectedProfilePda))) {
    throw new Error(
      "Expected profile PDA does not match canonical Comment Protocol PDA derivation",
    );
  }

  let computeBudgetCount = 0;
  let seenCuLimit = false;
  let seenCuPrice = false;
  let computeUnitLimit = 200_000n;
  let computeUnitPrice = 0n;
  let profileInstructionCount = 0;
  let referencesPda = false;

  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();
    if (pid === COMPUTE_BUDGET_PROGRAM_ID) {
      computeBudgetCount += 1;
      if (computeBudgetCount > MAX_COMPUTE_BUDGET_INSTRUCTIONS) {
        throw new Error("Too many ComputeBudget instructions in profile creation");
      }
      if (ix.keys && ix.keys.length > 0) {
        throw new Error("ComputeBudget instruction must not reference accounts");
      }
      if (!ix.data || ix.data.length === 0) {
        throw new Error("Empty ComputeBudget instruction in profile creation");
      }
      const opcode = ix.data[0];
      if (opcode === 2) {
        if (seenCuLimit) {
          throw new Error("Duplicate SetComputeUnitLimit instruction in profile creation");
        }
        if (ix.data.length !== 5) {
          throw new Error("Invalid SetComputeUnitLimit instruction in profile creation");
        }
        const units = readU32LE(ix.data, 1);
        if (units === 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
          throw new Error("Compute unit limit exceeds safe cap");
        }
        seenCuLimit = true;
        computeUnitLimit = BigInt(units);
      } else if (opcode === 3) {
        if (seenCuPrice) {
          throw new Error("Duplicate SetComputeUnitPrice instruction in profile creation");
        }
        if (ix.data.length !== 9) {
          throw new Error("Invalid SetComputeUnitPrice instruction in profile creation");
        }
        const microLamports = readU64LE(ix.data, 1);
        if (microLamports > MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS) {
          throw new Error("Priority fee rate exceeds safe cap");
        }
        seenCuPrice = true;
        computeUnitPrice = microLamports;
      } else {
        throw new Error(`Disallowed ComputeBudget instruction opcode: ${opcode}`);
      }
      continue;
    }

    if (pid !== allowedProgramId) {
      throw new Error(`Disallowed program in profile creation transaction: ${pid}`);
    }

    profileInstructionCount += 1;
    if (profileInstructionCount > 1) {
      throw new Error("Multiple Comment Protocol instructions are not permitted in profile creation");
    }

    if (!ix.data || ix.data.length < CREATE_PROFILE_DISCRIMINATOR.length) {
      throw new Error("Profile creation instruction data is missing Anchor discriminator");
    }
    for (let i = 0; i < CREATE_PROFILE_DISCRIMINATOR.length; i++) {
      if (ix.data[i] !== CREATE_PROFILE_DISCRIMINATOR[i]) {
        throw new Error(
          "Disallowed Comment Protocol instruction discriminator (expected create_user_profile)",
        );
      }
    }

    for (const key of ix.keys) {
      if (key.isSigner && !key.pubkey.equals(walletPk)) {
        throw new Error("Unexpected extra signer account in profile creation instruction");
      }
    }

    if (ix.keys.some((k) => k.pubkey.equals(expectedProfilePda))) {
      referencesPda = true;
    }
  }

  const totalPriorityFeeLamports = (computeUnitLimit * computeUnitPrice) / 1_000_000n;
  if (totalPriorityFeeLamports > MAX_PRIORITY_FEE_LAMPORTS) {
    throw new Error("Total priority fee exceeds safe cap");
  }

  if (profileInstructionCount !== 1 || !referencesPda) {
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
  const accessToken = typeof input.accessToken === "string" ? input.accessToken.trim() : "";
  if (!accessToken) return;

  const status = await fetchProfileStatus(input.wallet);
  if (status.onChainProfileExists) return;

  const base = getCommentProtocolApiBase();
  const prepRes = await fetch(`${base}/api/v1/profile/prepare`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ wallet: input.wallet }),
  });
  if (!prepRes.ok) return;

  const prepared = (await prepRes.json()) as {
    transaction: string;
    profilePda: string;
    profileCidHash: string;
  };

  const { Connection, Transaction: SolanaTransaction } = await import("@solana/web3.js");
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
  verifyPreparedProfileTransaction(tx, input.wallet, expectedPdaPk);

  const signed = await input.signTransaction(tx);
  const connection = new Connection(
    getSolanaRpcEndpoint(),
    getSolanaConnectionConfig(accessToken),
  );
  const sig = await connection.sendRawTransaction(signed.serialize());
  await confirmSolanaSignatureHttp(connection, sig, "confirmed");

  await fetch(`${base}/api/v1/profile/prepare`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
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
