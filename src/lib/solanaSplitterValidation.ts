import { PublicKey, SYSVAR_RENT_PUBKEY, type Transaction, type TransactionInstruction } from "@solana/web3.js";
import {
  CANONICAL_SOLANA_USDC_MINT,
  SOLANA_SYSTEM_PROGRAM_ID,
  SPL_ATA_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
} from "./usdcTransfers";

export const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";

/**
 * Canonical mainnet Solana Multi-Splitter program IDs deployed across TopNews & Comment Protocol.
 */
export const CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS = [
  "BMMHr7M6s9HWbtFQchudvARE19AWzNyixzg7v6Dti3J",
  "7SnCic1zDU5M7a4GvYTNHjZH7y4ykbrRknLC5nRmyFsw",
  "5wHkEuLUCebJJ99fTbCqDJsHd6sY2ydfabcUTSb1y8uK",
  "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB",
] as const;

const USER_SHARE_SEED_BYTES = new TextEncoder().encode("user_share");

/**
 * Exact 8-byte Anchor instruction discriminator for `global:withdraw_usdc`:
 * `sha256("global:withdraw_usdc")[0..8] = 723148b81b9cf39b`.
 */
export const WITHDRAW_USDC_DISCRIMINATOR = new Uint8Array([
  0x72, 0x31, 0x48, 0xb8, 0x1b, 0x9c, 0xf3, 0x9b,
]);

export const MAX_SPLITTER_TX_INSTRUCTIONS = 16;
export const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;
/** Maximum total priority fee allowed on a splitter claim transaction: 0.01 SOL (10,000,000 lamports). */
export const MAX_PRIORITY_FEE_LAMPORTS = 10_000_000n;
export const MAX_PRIORITY_FEE_MICRO_LAMPORTS = MAX_PRIORITY_FEE_LAMPORTS * 1_000_000n;
/** Per-CU ceiling (at 200k default CU, 50,000,000 micro-lamports/CU equals 0.01 SOL). */
export const MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS = 50_000_000n;

const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export class SplitterTransactionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SplitterTransactionValidationError";
  }
}

export interface ValidateSplitterClaimOptions {
  expectedWallet: string;
  allowedSplitterProgramIds?: readonly string[];
  expectedUsdcMint?: string;
  /** Optional allowlist of expected splitter pool PDAs (`keys[1]` on every `withdraw_usdc` instruction). */
  expectedSplitterPdas?: readonly string[];
}

export interface ValidatedSplitterClaimSummary {
  walletAddress: string;
  userUsdcAta: string;
  withdrawInstructionCount: number;
  ataCreateInstructionCount: number;
  computeBudgetInstructionCount: number;
  computeUnitLimit: number | null;
  computeUnitPriceMicroLamports: bigint | null;
}

function parseStrictPublicKey(raw: string, label: string): PublicKey {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed || !BASE58_PUBKEY_RE.test(trimmed)) {
    throw new SplitterTransactionValidationError(`Invalid ${label} public key.`);
  }
  try {
    const pk = new PublicKey(trimmed);
    if (pk.toBytes().length !== 32 || pk.toBase58() !== trimmed) {
      throw new SplitterTransactionValidationError(`Invalid ${label} public key.`);
    }
    return pk;
  } catch (err) {
    if (err instanceof SplitterTransactionValidationError) throw err;
    throw new SplitterTransactionValidationError(`Invalid ${label} public key.`);
  }
}

/**
 * Returns the canonical allowlist of Solana Multi-Splitter program IDs, plus an optional
 * valid base58 `VITE_SOLANA_SPLITTER_PROGRAM_ID` environment override.
 */
export function getAllowedSplitterProgramIds(extraEnvValue?: string | null): string[] {
  const out = new Set<string>(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS);
  const rawEnv =
    extraEnvValue !== undefined
      ? extraEnvValue
      : ((import.meta.env?.VITE_SOLANA_SPLITTER_PROGRAM_ID as string | undefined) ?? "");
  if (typeof rawEnv === "string" && rawEnv.trim()) {
    for (const part of rawEnv.split(",")) {
      const candidate = part.trim();
      if (!candidate || !BASE58_PUBKEY_RE.test(candidate)) continue;
      try {
        const pk = new PublicKey(candidate);
        if (pk.toBytes().length === 32 && pk.toBase58() === candidate) {
          out.add(candidate);
        }
      } catch {
        /* ignore malformed env program ID */
      }
    }
  }
  return Array.from(out);
}

function readUint32LE(data: Uint8Array, offset: number): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint32(offset, true);
}

function readBigUint64LE(data: Uint8Array, offset: number): bigint {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getBigUint64(offset, true);
}

function hasExactWithdrawUsdcDiscriminator(data: Uint8Array): boolean {
  if (data.length < WITHDRAW_USDC_DISCRIMINATOR.length) return false;
  for (let i = 0; i < WITHDRAW_USDC_DISCRIMINATOR.length; i++) {
    if (data[i] !== WITHDRAW_USDC_DISCRIMINATOR[i]) return false;
  }
  return true;
}

function assertNoUnexpectedSigners(
  ix: TransactionInstruction,
  walletPk: PublicKey,
  ixIndex: number,
): void {
  for (const meta of ix.keys) {
    if (meta.isSigner && !meta.pubkey.equals(walletPk)) {
      throw new SplitterTransactionValidationError(
        `Rejected splitter claim transaction: instruction #${ixIndex} requests unexpected signer ${meta.pubkey.toBase58()}.`,
      );
    }
  }
}

/**
 * Strictly validates a server-prepared Solana Multi-Splitter claim transaction BEFORE signing
 * so a compromised API or MITM cannot smuggle SOL/SPL transfers, approvals, authority changes,
 * arbitrary programs, excessive priority fees, or extra signers into the user's wallet prompt.
 */
export function validateSplitterClaimTransaction(
  tx: Transaction,
  options: ValidateSplitterClaimOptions,
): ValidatedSplitterClaimSummary {
  if (!tx || typeof tx !== "object" || !Array.isArray(tx.instructions)) {
    throw new SplitterTransactionValidationError("Invalid Solana transaction object.");
  }

  const walletPk = parseStrictPublicKey(options.expectedWallet, "expectedWallet");
  const usdcMintPk = parseStrictPublicKey(
    options.expectedUsdcMint ?? CANONICAL_SOLANA_USDC_MINT,
    "expectedUsdcMint",
  );
  const tokenProgramPk = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const ataProgramPk = new PublicKey(SPL_ATA_PROGRAM_ID);
  const systemProgramPk = new PublicKey(SOLANA_SYSTEM_PROGRAM_ID);

  const allowedIds = options.allowedSplitterProgramIds ?? getAllowedSplitterProgramIds();
  if (!Array.isArray(allowedIds) || allowedIds.length === 0) {
    throw new SplitterTransactionValidationError(
      "No allowed Solana splitter program IDs configured.",
    );
  }
  const allowedProgramSet = new Set<string>();
  for (const id of allowedIds) {
    allowedProgramSet.add(parseStrictPublicKey(id, "allowedSplitterProgramId").toBase58());
  }

  let expectedSplitterPdaSet: Set<string> | null = null;
  if (options.expectedSplitterPdas !== undefined) {
    if (!Array.isArray(options.expectedSplitterPdas) || options.expectedSplitterPdas.length === 0) {
      throw new SplitterTransactionValidationError(
        "No expected Solana splitter PDAs configured for claim validation.",
      );
    }
    expectedSplitterPdaSet = new Set<string>();
    for (const pda of options.expectedSplitterPdas) {
      expectedSplitterPdaSet.add(parseStrictPublicKey(pda, "expectedSplitterPda").toBase58());
    }
  }

  if (!tx.feePayer || !tx.feePayer.equals(walletPk)) {
    throw new SplitterTransactionValidationError(
      `Rejected splitter claim transaction: feePayer (${tx.feePayer?.toBase58() ?? "missing"}) does not match expected wallet ${walletPk.toBase58()}.`,
    );
  }

  if (Array.isArray(tx.signatures)) {
    for (const sigPair of tx.signatures) {
      if (sigPair?.publicKey && !sigPair.publicKey.equals(walletPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: unexpected transaction signer ${sigPair.publicKey.toBase58()}.`,
        );
      }
    }
  }

  const ixCount = tx.instructions.length;
  if (ixCount < 1 || ixCount > MAX_SPLITTER_TX_INSTRUCTIONS) {
    throw new SplitterTransactionValidationError(
      `Rejected splitter claim transaction: instruction count ${ixCount} must be between 1 and ${MAX_SPLITTER_TX_INSTRUCTIONS}.`,
    );
  }

  const [expectedUserUsdcAta] = PublicKey.findProgramAddressSync(
    [walletPk.toBuffer(), tokenProgramPk.toBuffer(), usdcMintPk.toBuffer()],
    ataProgramPk,
  );

  let withdrawInstructionCount = 0;
  let ataCreateInstructionCount = 0;
  let computeBudgetInstructionCount = 0;
  let computeUnitLimit: number | null = null;
  let computeUnitPriceMicroLamports: bigint | null = null;

  for (let i = 0; i < ixCount; i++) {
    const ix = tx.instructions[i];
    if (!ix || !ix.programId) {
      throw new SplitterTransactionValidationError(
        `Rejected splitter claim transaction: malformed instruction at index ${i}.`,
      );
    }

    assertNoUnexpectedSigners(ix, walletPk, i);
    const programIdStr = ix.programId.toBase58();
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(ix.data ?? []);

    if (programIdStr === COMPUTE_BUDGET_PROGRAM_ID) {
      if (ix.keys.length !== 0) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ComputeBudget instruction #${i} must not include account keys.`,
        );
      }
      if (data.length < 1) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: empty ComputeBudget instruction #${i}.`,
        );
      }
      const opcode = data[0];
      if (opcode === 2) {
        // SetComputeUnitLimit(u32)
        if (data.length !== 5) {
          throw new SplitterTransactionValidationError(
            `Rejected splitter claim transaction: invalid SetComputeUnitLimit payload length (${data.length}).`,
          );
        }
        if (computeUnitLimit !== null) {
          throw new SplitterTransactionValidationError(
            "Rejected splitter claim transaction: duplicate SetComputeUnitLimit instruction.",
          );
        }
        const units = readUint32LE(data, 1);
        if (units <= 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
          throw new SplitterTransactionValidationError(
            `Rejected splitter claim transaction: compute unit limit ${units} exceeds allowed range (1..${MAX_COMPUTE_UNIT_LIMIT}).`,
          );
        }
        computeUnitLimit = units;
        computeBudgetInstructionCount += 1;
        continue;
      }
      if (opcode === 3) {
        // SetComputeUnitPrice(u64 microLamports)
        if (data.length !== 9) {
          throw new SplitterTransactionValidationError(
            `Rejected splitter claim transaction: invalid SetComputeUnitPrice payload length (${data.length}).`,
          );
        }
        if (computeUnitPriceMicroLamports !== null) {
          throw new SplitterTransactionValidationError(
            "Rejected splitter claim transaction: duplicate SetComputeUnitPrice instruction.",
          );
        }
        const microLamports = readBigUint64LE(data, 1);
        if (microLamports > MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS) {
          throw new SplitterTransactionValidationError(
            `Rejected splitter claim transaction: compute unit price ${microLamports.toString()} micro-lamports exceeds safety cap.`,
          );
        }
        computeUnitPriceMicroLamports = microLamports;
        computeBudgetInstructionCount += 1;
        continue;
      }
      throw new SplitterTransactionValidationError(
        `Rejected splitter claim transaction: disallowed ComputeBudget opcode ${opcode} at instruction #${i}.`,
      );
    }

    if (programIdStr === SPL_ATA_PROGRAM_ID) {
      // Allow Create (empty data or [0]) or CreateIdempotent ([1]) ONLY for user's own canonical USDC ATA
      const validOpcode =
        data.length === 0 || (data.length === 1 && (data[0] === 0 || data[0] === 1));
      if (!validOpcode) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: disallowed Associated Token Account opcode at instruction #${i}.`,
        );
      }
      if (ix.keys.length !== 6 && ix.keys.length !== 7) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: unexpected ATA instruction account count (${ix.keys.length}) at instruction #${i}.`,
        );
      }
      const [payerKey, ataKey, ownerKey, mintKey, sysKey, tokKey, maybeRentKey] = ix.keys;
      if (!payerKey.pubkey.equals(walletPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA payer ${payerKey.pubkey.toBase58()} does not match expected wallet.`,
        );
      }
      if (!ataKey.pubkey.equals(expectedUserUsdcAta)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA address ${ataKey.pubkey.toBase58()} does not match user's canonical USDC ATA.`,
        );
      }
      if (!ownerKey.pubkey.equals(walletPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA owner ${ownerKey.pubkey.toBase58()} does not match expected wallet.`,
        );
      }
      if (!mintKey.pubkey.equals(usdcMintPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA mint ${mintKey.pubkey.toBase58()} does not match expected USDC mint.`,
        );
      }
      if (!sysKey.pubkey.equals(systemProgramPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA system program mismatch at instruction #${i}.`,
        );
      }
      if (!tokKey.pubkey.equals(tokenProgramPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: ATA token program mismatch at instruction #${i}.`,
        );
      }
      if (maybeRentKey) {
        if (!maybeRentKey.pubkey.equals(SYSVAR_RENT_PUBKEY) || maybeRentKey.isWritable) {
          throw new SplitterTransactionValidationError(
            `Rejected splitter claim transaction: invalid 7th ATA account at instruction #${i}.`,
          );
        }
      }
      ataCreateInstructionCount += 1;
      continue;
    }

    if (allowedProgramSet.has(programIdStr)) {
      if (!hasExactWithdrawUsdcDiscriminator(data)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter instruction #${i} does not match Anchor global:withdraw_usdc discriminator.`,
        );
      }
      if (data.length !== 16) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} must have 16-byte payload (got ${data.length}).`,
        );
      }
      const withdrawAmountMicro = readBigUint64LE(data, 8);
      if (withdrawAmountMicro !== 0n) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} must request full withdrawal (amount=0, got ${withdrawAmountMicro.toString()}).`,
        );
      }
      if (ix.keys.length !== 6) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} must have exactly 6 accounts (got ${ix.keys.length}).`,
        );
      }
      const [
        userKey,
        poolKey,
        userShareKey,
        _splitterVaultKey,
        userUsdcAtaKey,
        tokenProgKey,
      ] = ix.keys;
      if (!userKey.isSigner || !userKey.pubkey.equals(walletPk)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} account[0] must be expected wallet as signer.`,
        );
      }
      if (expectedSplitterPdaSet && !expectedSplitterPdaSet.has(poolKey.pubkey.toBase58())) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} targets unexpected splitter pool PDA ${poolKey.pubkey.toBase58()}.`,
        );
      }
      const [expectedUserSharePda] = PublicKey.findProgramAddressSync(
        [USER_SHARE_SEED_BYTES, poolKey.pubkey.toBuffer(), walletPk.toBuffer()],
        ix.programId,
      );
      if (!userShareKey.pubkey.equals(expectedUserSharePda)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} account[2] does not match canonical user_share PDA.`,
        );
      }
      if (!userUsdcAtaKey.isWritable || !userUsdcAtaKey.pubkey.equals(expectedUserUsdcAta)) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} account[4] does not target user's canonical writable USDC ATA.`,
        );
      }
      if (
        !tokenProgKey.pubkey.equals(tokenProgramPk) ||
        tokenProgKey.isWritable ||
        tokenProgKey.isSigner
      ) {
        throw new SplitterTransactionValidationError(
          `Rejected splitter claim transaction: splitter withdraw_usdc instruction #${i} account[5] must be readonly SPL Token Program.`,
        );
      }
      withdrawInstructionCount += 1;
      continue;
    }

    throw new SplitterTransactionValidationError(
      `Rejected splitter claim transaction: disallowed program ${programIdStr} at instruction #${i}.`,
    );
  }

  if (withdrawInstructionCount < 1) {
    throw new SplitterTransactionValidationError(
      "Rejected splitter claim transaction: must contain at least one canonical withdraw_usdc instruction.",
    );
  }

  if (computeUnitPriceMicroLamports !== null && computeUnitPriceMicroLamports > 0n) {
    const nonComputeBudgetIxCount = ixCount - computeBudgetInstructionCount;
    const effectiveUnits = BigInt(
      computeUnitLimit ??
        Math.min(MAX_COMPUTE_UNIT_LIMIT, Math.max(200_000, nonComputeBudgetIxCount * 200_000)),
    );
    const totalPriorityFeeMicroLamports = effectiveUnits * computeUnitPriceMicroLamports;
    if (totalPriorityFeeMicroLamports > MAX_PRIORITY_FEE_MICRO_LAMPORTS) {
      throw new SplitterTransactionValidationError(
        `Rejected splitter claim transaction: priority fee exceeds 0.01 SOL safety cap (${totalPriorityFeeMicroLamports.toString()} micro-lamports).`,
      );
    }
  }

  return {
    walletAddress: walletPk.toBase58(),
    userUsdcAta: expectedUserUsdcAta.toBase58(),
    withdrawInstructionCount,
    ataCreateInstructionCount,
    computeBudgetInstructionCount,
    computeUnitLimit,
    computeUnitPriceMicroLamports,
  };
}
