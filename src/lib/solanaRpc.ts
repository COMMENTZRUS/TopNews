import { getApiBase } from "./apiBase";

/**
 * Returns an absolute HTTP(S) Solana JSON-RPC endpoint safe for browser requests.
 * Defaults to TopNews-API's server-side proxy (`/api/topnews/wallets/solana-rpc`)
 * so browser Origin headers never trigger HTTP 403 from public Solana RPCs.
 */
export function getSolanaRpcEndpoint(): string {
  const custom = (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
  if (custom) return custom;
  const apiBase = getApiBase().replace(/\/+$/, "");
  const path = `${apiBase}/wallets/solana-rpc`;
  if (/^https?:\/\//i.test(path)) return path;
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${path.startsWith("/") ? "" : "/"}${path}`;
  }
  return `https://topnews.network${path.startsWith("/") ? "" : "/"}${path}`;
}

/**
 * Confirms a Solana transaction signature using pure HTTP `getSignatureStatuses` polling
 * (works reliably through HTTP RPC proxies without needing a WebSocket endpoint).
 */
export async function confirmSolanaSignatureHttp(
  connection: {
    getSignatureStatuses: (
      signatures: string[],
      config?: { searchTransactionHistory: boolean },
    ) => Promise<{
      value: Array<{
        err: unknown;
        confirmationStatus?: "processed" | "confirmed" | "finalized" | null;
      } | null>;
    }>;
  },
  signature: string,
  target: "confirmed" | "finalized" = "confirmed",
  timeoutMs = 90_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = res?.value?.[0];
      if (status) {
        if (status.err) {
          const rawErr = JSON.stringify(status.err);
          if (rawErr.includes('"Custom":1')) {
            throw new Error(
              "Insufficient USDC balance in your Solana wallet for this donation amount.",
            );
          }
          throw new Error(`Solana transaction failed on-chain: ${rawErr}`);
        }
        if (
          status.confirmationStatus === "finalized" ||
          (target === "confirmed" && status.confirmationStatus === "confirmed")
        ) {
          return;
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith("Solana transaction failed on-chain:") ||
          err.message.startsWith("Insufficient USDC balance"))
      ) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(
    `Timed out waiting for Solana confirmation. Signature: ${signature} — you can paste it into "Verify Tx" below.`,
  );
}

export interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isConnected?: boolean;
  publicKey?: { toBase58(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<boolean | { publicKey?: { toBase58(): string } }>;
  signTransaction?: (
    tx: import("@solana/web3.js").Transaction,
  ) => Promise<import("@solana/web3.js").Transaction>;
  signAndSendTransaction?: (
    tx: import("@solana/web3.js").Transaction,
  ) => Promise<{ signature: string } | string>;
}

/**
 * Finds an installed browser Solana wallet provider directly (Phantom, Solflare, Backpack, etc.)
 * without routing through Privy's external connector modal (which redirects to the Chrome Web Store
 * if its lazy Wallet Standard session missed the initial page load).
 */
export function getInjectedSolanaProvider(): {
  provider: InjectedSolanaProvider;
  label: string;
} | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } & InjectedSolanaProvider;
    solana?: InjectedSolanaProvider & { providers?: InjectedSolanaProvider[] };
  };

  if (win.phantom?.solana) {
    return { provider: win.phantom.solana, label: "Phantom" };
  }
  if (win.solana?.isPhantom) {
    return { provider: win.solana, label: "Phantom" };
  }
  const multiPhantom = win.solana?.providers?.find((p) => p?.isPhantom);
  if (multiPhantom) {
    return { provider: multiPhantom, label: "Phantom" };
  }
  if (win.solflare) {
    return { provider: win.solflare, label: "Solflare" };
  }
  if (win.backpack?.solana) {
    return { provider: win.backpack.solana, label: "Backpack" };
  }
  if (win.solana) {
    return { provider: win.solana, label: "Solana Wallet" };
  }
  return null;
}

export const CANONICAL_SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const CANONICAL_SOLANA_SPLITTER_PROGRAM_ID =
  "BMMHr7M6s9HWbtFQchudvARE19AWzNyixzg7v6Dti3J";

const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Anchor discriminator: sha256("global:withdraw_usdc").slice(0, 8)
const WITHDRAW_USDC_DISCRIMINATOR = new Uint8Array([114, 49, 72, 184, 27, 156, 243, 155]);

const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;
const MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS = 5_000_000n;
const MAX_PRIORITY_FEE_LAMPORTS = 10_000_000n; // 0.01 SOL
const MAX_SPLITTER_CLAIM_INSTRUCTIONS = 35;

function readU32LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 4) {
    throw new Error("Truncated ComputeBudget instruction data.");
  }
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function readU64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) {
    throw new Error("Truncated ComputeBudget instruction data.");
  }
  let val = 0n;
  for (let i = 7; i >= 0; i--) {
    val = (val << 8n) | BigInt(buf[offset + i]);
  }
  return val;
}

function hasWithdrawUsdcDiscriminator(data: Uint8Array | undefined): boolean {
  if (!data || data.length < WITHDRAW_USDC_DISCRIMINATOR.length) return false;
  for (let i = 0; i < WITHDRAW_USDC_DISCRIMINATOR.length; i++) {
    if (data[i] !== WITHDRAW_USDC_DISCRIMINATOR[i]) return false;
  }
  return true;
}

/**
 * Verifies a server-prepared Solana Multi-Splitter claim transaction before client signing.
 * Enforces feePayer ownership, strict program allowlist, ComputeBudget fee caps,
 * USDC ATA target restrictions, and Anchor `withdraw_usdc` discriminator + PDA/wallet binding.
 */
export function verifyPreparedSplitterClaimTx(
  tx: import("@solana/web3.js").Transaction,
  expectedWallet: string,
  expectedSplitterProgramId: string,
  expectedSplitterPdas: string[],
): void {
  const wallet = expectedWallet.trim();
  const splitterProgramId = expectedSplitterProgramId.trim();
  if (!SOLANA_BASE58_RE.test(wallet)) {
    throw new Error("Invalid expected Solana wallet address.");
  }
  if (
    !SOLANA_BASE58_RE.test(splitterProgramId) ||
    splitterProgramId === SYSTEM_PROGRAM_ID ||
    splitterProgramId === SPL_TOKEN_PROGRAM_ID ||
    splitterProgramId === ASSOCIATED_TOKEN_PROGRAM_ID ||
    splitterProgramId === COMPUTE_BUDGET_PROGRAM_ID
  ) {
    throw new Error("Invalid Solana splitter program ID.");
  }

  const pdaSet = new Set(
    expectedSplitterPdas
      .map((p) => (typeof p === "string" ? p.trim() : ""))
      .filter((p) => SOLANA_BASE58_RE.test(p)),
  );
  if (pdaSet.size === 0) {
    throw new Error("Missing expected splitter pool PDAs for claim verification.");
  }

  if (!tx.feePayer || tx.feePayer.toBase58() !== wallet) {
    throw new Error("Splitter claim tx fee payer does not match connected Solana wallet.");
  }
  if (
    !tx.instructions ||
    tx.instructions.length < 1 ||
    tx.instructions.length > MAX_SPLITTER_CLAIM_INSTRUCTIONS
  ) {
    throw new Error("Unexpected instruction count in splitter claim transaction.");
  }

  let computeUnitLimit = 200_000n;
  let computeUnitPrice = 0n;
  let splitterIxCount = 0;
  let ataIxCount = 0;

  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();

    if (pid === COMPUTE_BUDGET_PROGRAM_ID) {
      if (!ix.data || ix.data.length === 0) {
        throw new Error("Empty ComputeBudget instruction in splitter claim transaction.");
      }
      const opcode = ix.data[0];
      if (opcode === 1) {
        if (ix.data.length !== 5) {
          throw new Error("Invalid RequestHeapFrame instruction in splitter claim transaction.");
        }
      } else if (opcode === 2) {
        if (ix.data.length !== 5) {
          throw new Error("Invalid SetComputeUnitLimit instruction in splitter claim transaction.");
        }
        const units = readU32LE(ix.data, 1);
        if (units === 0 || units > MAX_COMPUTE_UNIT_LIMIT) {
          throw new Error("Splitter claim compute unit limit exceeds safe cap.");
        }
        computeUnitLimit = BigInt(units);
      } else if (opcode === 3) {
        if (ix.data.length !== 9) {
          throw new Error("Invalid SetComputeUnitPrice instruction in splitter claim transaction.");
        }
        const microLamports = readU64LE(ix.data, 1);
        if (microLamports > MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS) {
          throw new Error("Splitter claim priority fee rate exceeds safe cap.");
        }
        computeUnitPrice = microLamports;
      } else {
        throw new Error(`Disallowed ComputeBudget opcode in splitter claim transaction: ${opcode}`);
      }
      continue;
    }

    if (pid === ASSOCIATED_TOKEN_PROGRAM_ID) {
      ataIxCount += 1;
      if (ataIxCount > 1) {
        throw new Error("Too many ATA creation instructions in splitter claim transaction.");
      }
      const validAtaData =
        !ix.data ||
        ix.data.length === 0 ||
        (ix.data.length === 1 && (ix.data[0] === 0 || ix.data[0] === 1));
      if (!validAtaData) {
        throw new Error("Disallowed Associated Token Program instruction in splitter claim tx.");
      }
      if (!ix.keys || ix.keys.length < 6) {
        throw new Error("Malformed ATA creation instruction in splitter claim transaction.");
      }
      const payerKey = ix.keys[0].pubkey.toBase58();
      const ownerKey = ix.keys[2].pubkey.toBase58();
      const mintKey = ix.keys[3].pubkey.toBase58();
      const sysKey = ix.keys[4].pubkey.toBase58();
      const tokenKey = ix.keys[5].pubkey.toBase58();
      if (
        payerKey !== wallet ||
        ownerKey !== wallet ||
        mintKey !== CANONICAL_SOLANA_USDC_MINT ||
        sysKey !== SYSTEM_PROGRAM_ID ||
        tokenKey !== SPL_TOKEN_PROGRAM_ID
      ) {
        throw new Error(
          "ATA creation in splitter claim transaction must target only your wallet and USDC mint.",
        );
      }
      continue;
    }

    if (pid === splitterProgramId) {
      if (!hasWithdrawUsdcDiscriminator(ix.data)) {
        throw new Error("Splitter claim instruction does not invoke withdraw_usdc.");
      }
      const hasWalletSigner = ix.keys.some(
        (k) => k.pubkey.toBase58() === wallet && k.isSigner,
      );
      if (!hasWalletSigner) {
        throw new Error("Splitter claim instruction does not reference your wallet as signer.");
      }
      const hasExpectedPda = ix.keys.some((k) => pdaSet.has(k.pubkey.toBase58()));
      if (!hasExpectedPda) {
        throw new Error("Splitter claim instruction does not reference an expected pool PDA.");
      }
      splitterIxCount += 1;
      continue;
    }

    throw new Error(`Disallowed program in splitter claim transaction: ${pid}`);
  }

  const totalPriorityFeeLamports = (computeUnitLimit * computeUnitPrice) / 1_000_000n;
  if (totalPriorityFeeLamports > MAX_PRIORITY_FEE_LAMPORTS) {
    throw new Error("Splitter claim total priority fee exceeds 0.01 SOL cap.");
  }

  if (splitterIxCount < 1) {
    throw new Error("Splitter claim transaction contains no withdraw_usdc instructions.");
  }
}

export async function connectInjectedSolanaProvider(
  provider: InjectedSolanaProvider,
  onlyIfTrusted = false,
): Promise<string | null> {
  const res = await provider.connect(onlyIfTrusted ? { onlyIfTrusted: true } : undefined);
  const fromRes =
    typeof res === "object" && res !== null && "publicKey" in res
      ? res.publicKey?.toBase58()
      : undefined;
  return fromRes ?? provider.publicKey?.toBase58() ?? null;
}
