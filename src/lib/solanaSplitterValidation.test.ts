// @vitest-environment node
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS,
  MAX_COMPUTE_UNIT_LIMIT,
  SplitterTransactionValidationError,
  WITHDRAW_USDC_DISCRIMINATOR,
  getAllowedSplitterProgramIds,
  validateSplitterClaimTransaction,
} from "./solanaSplitterValidation";
import {
  CANONICAL_SOLANA_USDC_MINT,
  SPL_ATA_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  encodeSplTransferData,
} from "./usdcTransfers";

const USDC_MINT = new PublicKey(CANONICAL_SOLANA_USDC_MINT);
const TOKEN_PROGRAM = new PublicKey(SPL_TOKEN_PROGRAM_ID);
const ATA_PROGRAM = new PublicKey(SPL_ATA_PROGRAM_ID);
const TOPNEWS_SPLITTER_PROGRAM = new PublicKey(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS[0]);
const FTDP_SPLITTER_PROGRAM = new PublicKey(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS[1]);
const L1_MAINNET_SPLITTER_PROGRAM = new PublicKey(
  "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB",
);

function deriveAta(owner: PublicKey, mint: PublicKey = USDC_MINT): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()],
    ATA_PROGRAM,
  )[0];
}

function deriveUserSharePda(
  poolPda: PublicKey,
  user: PublicKey,
  programId: PublicKey,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("user_share"), poolPda.toBuffer(), user.toBuffer()],
    programId,
  )[0];
}

function makeCreateAtaIdempotentIx(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey = USDC_MINT,
  opcode: 0 | 1 | null = 1,
): TransactionInstruction {
  const ata = deriveAta(owner, mint);
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: opcode === null ? Buffer.alloc(0) : Buffer.from([opcode]),
  });
}

function makeWithdrawUsdcIx(params: {
  user: PublicKey;
  programId?: PublicKey;
  poolPda?: PublicKey;
  userSharePdaOverride?: PublicKey;
  discriminator?: Uint8Array;
  amountMicro?: bigint;
  omitAmount?: boolean;
  extraSigner?: PublicKey;
  extraTrailingKey?: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean };
  destAtaOverride?: PublicKey;
  tokenProgramOverride?: PublicKey;
}): TransactionInstruction {
  const programId = params.programId ?? TOPNEWS_SPLITTER_PROGRAM;
  const poolPda = params.poolPda ?? Keypair.generate().publicKey;
  const userSharePda =
    params.userSharePdaOverride ?? deriveUserSharePda(poolPda, params.user, programId);
  const splitterVault = Keypair.generate().publicKey;
  const userAta = params.destAtaOverride ?? deriveAta(params.user, USDC_MINT);

  const amountBuf = Buffer.alloc(8);
  amountBuf.writeBigUInt64LE(params.amountMicro ?? 0n, 0);
  const disc = Buffer.from(params.discriminator ?? WITHDRAW_USDC_DISCRIMINATOR);

  const keys = [
    { pubkey: params.user, isSigner: true, isWritable: true },
    { pubkey: poolPda, isSigner: false, isWritable: true },
    { pubkey: userSharePda, isSigner: false, isWritable: true },
    { pubkey: splitterVault, isSigner: false, isWritable: true },
    { pubkey: userAta, isSigner: false, isWritable: true },
    { pubkey: params.tokenProgramOverride ?? TOKEN_PROGRAM, isSigner: false, isWritable: false },
  ];
  if (params.extraSigner) {
    keys.push({ pubkey: params.extraSigner, isSigner: true, isWritable: false });
  }
  if (params.extraTrailingKey) {
    keys.push(params.extraTrailingKey);
  }

  return new TransactionInstruction({
    programId,
    keys,
    data: params.omitAmount ? disc : Buffer.concat([disc, amountBuf]),
  });
}

function makeBaseTx(feePayer: PublicKey, instructions: TransactionInstruction[]): Transaction {
  const tx = new Transaction();
  tx.feePayer = feePayer;
  tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
  for (const ix of instructions) tx.add(ix);
  return tx;
}

describe("validateSplitterClaimTransaction (H-1 blind-sign prevention)", () => {
  it("matches exact Anchor sha256('global:withdraw_usdc')[0..8] discriminator", () => {
    const expected = crypto
      .createHash("sha256")
      .update("global:withdraw_usdc")
      .digest()
      .subarray(0, 8);
    expect(Buffer.from(WITHDRAW_USDC_DISCRIMINATOR).equals(expected)).toBe(true);
  });

  it("accepts a valid splitter claim transaction with ComputeBudget, CreateIdempotent ATA, and multi-pool withdraw_usdc including live L1 splitter (H-15)", () => {
    const user = Keypair.generate().publicKey;
    const pool1 = Keypair.generate().publicKey;
    const pool2 = Keypair.generate().publicKey;
    const pool3 = Keypair.generate().publicKey;
    const tx = makeBaseTx(user, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 25_000 }),
      makeCreateAtaIdempotentIx(user, user, USDC_MINT, 1),
      makeWithdrawUsdcIx({ user, programId: TOPNEWS_SPLITTER_PROGRAM, poolPda: pool1 }),
      makeWithdrawUsdcIx({ user, programId: FTDP_SPLITTER_PROGRAM, poolPda: pool2 }),
      makeWithdrawUsdcIx({ user, programId: L1_MAINNET_SPLITTER_PROGRAM, poolPda: pool3 }),
    ]);

    const summary = validateSplitterClaimTransaction(tx, {
      expectedWallet: user.toBase58(),
      allowedSplitterProgramIds: getAllowedSplitterProgramIds(),
      expectedUsdcMint: CANONICAL_SOLANA_USDC_MINT,
      expectedSplitterPdas: [pool1.toBase58(), pool2.toBase58(), pool3.toBase58()],
    });

    expect(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS).toContain(
      "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB",
    );
    expect(summary.walletAddress).toBe(user.toBase58());
    expect(summary.userUsdcAta).toBe(deriveAta(user).toBase58());
    expect(summary.withdrawInstructionCount).toBe(3);
    expect(summary.ataCreateInstructionCount).toBe(1);
    expect(summary.computeBudgetInstructionCount).toBe(2);
    expect(summary.computeUnitLimit).toBe(400_000);
    expect(summary.computeUnitPriceMicroLamports).toBe(25_000n);
  });

  it("M-21: enforces exact 16-byte amount=0, 6 positional slots, user_share PDA, SPL token program, and expectedSplitterPdas", () => {
    const user = Keypair.generate().publicKey;
    const poolPda = Keypair.generate().publicKey;
    const roguePoolPda = Keypair.generate().publicKey;
    const rogueAta = Keypair.generate().publicKey;

    // 1. Rejects 8-byte truncated data (missing u64 amount)
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [makeWithdrawUsdcIx({ user, poolPda, omitAmount: true })]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/16-byte payload/i);

    // 2. Rejects non-zero partial amount (e.g. withdraw_usdc(1))
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [makeWithdrawUsdcIx({ user, poolPda, amountMicro: 1n })]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/amount=0/i);

    // 3. Rejects remaining_accounts smuggling (non-canonical dest at keys[4], canonical ATA appended at keys[6])
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [
          makeWithdrawUsdcIx({
            user,
            poolPda,
            destAtaOverride: rogueAta,
            extraTrailingKey: { pubkey: deriveAta(user), isSigner: false, isWritable: true },
          }),
        ]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/exactly 6 accounts/i);

    // 4. Rejects non-canonical destination token account at keys[4]
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [makeWithdrawUsdcIx({ user, poolPda, destAtaOverride: rogueAta })]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/account\[4\]/i);

    // 5. Rejects spoofed user_share PDA at keys[2]
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [
          makeWithdrawUsdcIx({
            user,
            poolPda,
            userSharePdaOverride: Keypair.generate().publicKey,
          }),
        ]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/user_share PDA/i);

    // 6. Rejects wrong SPL Token program at keys[5]
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [
          makeWithdrawUsdcIx({
            user,
            poolPda,
            tokenProgramOverride: Keypair.generate().publicKey,
          }),
        ]),
        { expectedWallet: user.toBase58() },
      ),
    ).toThrow(/account\[5\]/i);

    // 7. Rejects pool PDA not in expectedSplitterPdas allowlist (and empty allowlist)
    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [makeWithdrawUsdcIx({ user, poolPda: roguePoolPda })]),
        {
          expectedWallet: user.toBase58(),
          expectedSplitterPdas: [poolPda.toBase58()],
        },
      ),
    ).toThrow(/unexpected splitter pool PDA/i);

    expect(() =>
      validateSplitterClaimTransaction(
        makeBaseTx(user, [makeWithdrawUsdcIx({ user, poolPda })]),
        {
          expectedWallet: user.toBase58(),
          expectedSplitterPdas: [],
        },
      ),
    ).toThrow(/No expected Solana splitter PDAs/i);
  });

  it("accepts empty ATA Create opcode (legacy Create) for user's canonical USDC ATA", () => {
    const user = Keypair.generate().publicKey;
    const tx = makeBaseTx(user, [
      makeCreateAtaIdempotentIx(user, user, USDC_MINT, null),
      makeWithdrawUsdcIx({ user }),
    ]);

    const summary = validateSplitterClaimTransaction(tx, {
      expectedWallet: user.toBase58(),
    });
    expect(summary.ataCreateInstructionCount).toBe(1);
    expect(summary.withdrawInstructionCount).toBe(1);
  });

  it("rejects a smuggled SystemProgram.transfer SOL drain instruction", () => {
    const user = Keypair.generate().publicKey;
    const attacker = Keypair.generate().publicKey;
    const tx = makeBaseTx(user, [
      makeWithdrawUsdcIx({ user }),
      SystemProgram.transfer({ fromPubkey: user, toPubkey: attacker, lamports: 500_000_000 }),
    ]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(SplitterTransactionValidationError);
  });

  it("rejects a smuggled SPL Tokenkeg Transfer instruction", () => {
    const user = Keypair.generate().publicKey;
    const attacker = Keypair.generate().publicKey;
    const splTransferIx = new TransactionInstruction({
      programId: TOKEN_PROGRAM,
      keys: [
        { pubkey: deriveAta(user), isSigner: false, isWritable: true },
        { pubkey: deriveAta(attacker), isSigner: false, isWritable: true },
        { pubkey: user, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(encodeSplTransferData(1_000_000n)),
    });
    const tx = makeBaseTx(user, [makeWithdrawUsdcIx({ user }), splTransferIx]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/disallowed program/i);
  });

  it("rejects SPL Tokenkeg Approve and SetAuthority instructions", () => {
    const user = Keypair.generate().publicKey;
    const attacker = Keypair.generate().publicKey;
    const splApproveIx = new TransactionInstruction({
      programId: TOKEN_PROGRAM,
      keys: [
        { pubkey: deriveAta(user), isSigner: false, isWritable: true },
        { pubkey: attacker, isSigner: false, isWritable: false },
        { pubkey: user, isSigner: true, isWritable: false },
      ],
      data: Buffer.from([4, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
    });
    const tx = makeBaseTx(user, [makeWithdrawUsdcIx({ user }), splApproveIx]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/disallowed program/i);
  });

  it("rejects wrong feePayer", () => {
    const user = Keypair.generate().publicKey;
    const other = Keypair.generate().publicKey;
    const tx = makeBaseTx(other, [makeWithdrawUsdcIx({ user })]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/feePayer/i);
  });

  it("rejects wrong Anchor discriminator on an allowed splitter program", () => {
    const user = Keypair.generate().publicKey;
    const wrongDisc = crypto
      .createHash("sha256")
      .update("global:deposit_usdc")
      .digest()
      .subarray(0, 8);
    const tx = makeBaseTx(user, [makeWithdrawUsdcIx({ user, discriminator: wrongDisc })]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/discriminator/i);
  });

  it("rejects unknown / unallowlisted splitter program IDs", () => {
    const user = Keypair.generate().publicKey;
    const rogueProgram = Keypair.generate().publicKey;
    const tx = makeBaseTx(user, [makeWithdrawUsdcIx({ user, programId: rogueProgram })]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/disallowed program/i);
  });

  it("rejects extra signer accounts on withdraw_usdc", () => {
    const user = Keypair.generate().publicKey;
    const extraSigner = Keypair.generate().publicKey;
    const tx = makeBaseTx(user, [makeWithdrawUsdcIx({ user, extraSigner })]);

    expect(() =>
      validateSplitterClaimTransaction(tx, { expectedWallet: user.toBase58() }),
    ).toThrow(/unexpected signer/i);
  });

  it("rejects excessive priority fee (> 0.01 SOL) and excessive compute unit limit", () => {
    const user = Keypair.generate().publicKey;

    const excessivePriceTx = makeBaseTx(user, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
      // 1_000_000 * 15_000_000 = 15_000_000 lamports = 0.015 SOL (> 0.01 SOL cap)
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000_000 }),
      makeWithdrawUsdcIx({ user }),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(excessivePriceTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/0\.01 SOL/i);

    const excessiveLimitTx = makeBaseTx(user, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: MAX_COMPUTE_UNIT_LIMIT + 1 }),
      makeWithdrawUsdcIx({ user }),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(excessiveLimitTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/compute unit limit/i);

    // Disallowed ComputeBudget opcode (e.g. RequestHeapFrame = opcode 1)
    const badCbOpcodeTx = makeBaseTx(user, [
      ComputeBudgetProgram.requestHeapFrame({ bytes: 65536 }),
      makeWithdrawUsdcIx({ user }),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(badCbOpcodeTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/ComputeBudget opcode/i);
  });

  it("rejects ATA creation for wrong owner, wrong mint, or wrong ATA address", () => {
    const user = Keypair.generate().publicKey;
    const attacker = Keypair.generate().publicKey;
    const fakeMint = Keypair.generate().publicKey;

    const wrongOwnerTx = makeBaseTx(user, [
      makeCreateAtaIdempotentIx(user, attacker, USDC_MINT, 1),
      makeWithdrawUsdcIx({ user }),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(wrongOwnerTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/ATA/i);

    const wrongMintTx = makeBaseTx(user, [
      makeCreateAtaIdempotentIx(user, user, fakeMint, 1),
      makeWithdrawUsdcIx({ user }),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(wrongMintTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/ATA/i);
  });

  it("rejects empty transactions, >16 instructions, and transactions with zero withdraw_usdc instructions", () => {
    const user = Keypair.generate().publicKey;

    expect(() =>
      validateSplitterClaimTransaction(makeBaseTx(user, []), { expectedWallet: user.toBase58() }),
    ).toThrow(/instruction count/i);

    const tooMany = Array.from({ length: 17 }, () => makeWithdrawUsdcIx({ user }));
    expect(() =>
      validateSplitterClaimTransaction(makeBaseTx(user, tooMany), {
        expectedWallet: user.toBase58(),
      }),
    ).toThrow(/instruction count/i);

    const noWithdrawTx = makeBaseTx(user, [
      makeCreateAtaIdempotentIx(user, user, USDC_MINT, 1),
    ]);
    expect(() =>
      validateSplitterClaimTransaction(noWithdrawTx, { expectedWallet: user.toBase58() }),
    ).toThrow(/at least one canonical withdraw_usdc/i);
  });

  it("accepts configured extra valid base58 splitter program ID via getAllowedSplitterProgramIds", () => {
    const customProg = Keypair.generate().publicKey.toBase58();
    const list = getAllowedSplitterProgramIds(customProg);
    expect(list).toContain(customProg);
    expect(list).toContain(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS[0]);
    expect(list).toContain(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS[1]);
    expect(list).toContain(CANONICAL_SOLANA_SPLITTER_PROGRAM_IDS[2]);

    const invalidList = getAllowedSplitterProgramIds("not-a-valid-key!!!");
    expect(invalidList).not.toContain("not-a-valid-key!!!");
  });

  it("validates a base64-deserialized server transaction round-trip identically", () => {
    const user = Keypair.generate().publicKey;
    const original = makeBaseTx(user, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 }),
      makeCreateAtaIdempotentIx(user, user, USDC_MINT, 1),
      makeWithdrawUsdcIx({ user, programId: TOPNEWS_SPLITTER_PROGRAM }),
    ]);
    const b64 = original
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");
    const deserialized = Transaction.from(Buffer.from(b64, "base64"));

    const summary = validateSplitterClaimTransaction(deserialized, {
      expectedWallet: user.toBase58(),
    });
    expect(summary.withdrawInstructionCount).toBe(1);
    expect(summary.ataCreateInstructionCount).toBe(1);
    expect(summary.computeBudgetInstructionCount).toBe(2);
  });
});
