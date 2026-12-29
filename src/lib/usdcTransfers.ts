import type { AuthUserLike, WalletLike } from "../assets/providers/authBridge";
import { collectLinkedWallets, detectWalletChain, isEmbeddedWallet } from "./walletNormalize";

export const CANONICAL_SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const CANONICAL_ETHEREUM_USDC_CONTRACT = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const SPL_ATA_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SOLANA_SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

export type EthereumProviderLike = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

export function getInjectedEthereumProvider(): EthereumProviderLike | null {
  if (typeof window === "undefined") return null;
  return (
    (window as unknown as { ethereum?: EthereumProviderLike }).ethereum ?? null
  );
}

/**
 * Returns all deduplicated Solana wallets, prioritizing linked external -> linked embedded
 * wallets ahead of any unlinked browser extension when `allowedAddresses` is supplied.
 * NEVER includes EVM wallets.
 */
export function selectAllSolanaWallets(
  wallets: WalletLike[],
  allowedAddresses?: readonly string[],
): WalletLike[] {
  const byAddr = new Map<string, WalletLike>();
  for (const w of wallets) {
    const addr = (w.address || w.walletAddress || "").trim();
    if (!addr) continue;
    if (detectWalletChain(addr, w.chainType) !== "solana") continue;
    const existing = byAddr.get(addr);
    if (!existing) {
      byAddr.set(addr, w);
      continue;
    }
    const existingEmbedded = isEmbeddedWallet(existing);
    const nextEmbedded = isEmbeddedWallet(w);
    if (existingEmbedded && !nextEmbedded) {
      byAddr.set(addr, w);
    } else if (existingEmbedded === nextEmbedded && !existing.signTransaction && w.signTransaction) {
      byAddr.set(addr, w);
    }
  }

  const allowedSet =
    allowedAddresses && allowedAddresses.length > 0
      ? new Set(allowedAddresses.map((a) => a.trim()).filter(Boolean))
      : null;

  const linkedExternal: WalletLike[] = [];
  const linkedEmbedded: WalletLike[] = [];
  const unlinkedExternal: WalletLike[] = [];
  const unlinkedEmbedded: WalletLike[] = [];

  for (const [addr, w] of byAddr.entries()) {
    const isEmb = isEmbeddedWallet(w);
    if (allowedSet) {
      if (allowedSet.has(addr)) {
        if (isEmb) linkedEmbedded.push(w);
        else linkedExternal.push(w);
      } else {
        if (isEmb) unlinkedEmbedded.push(w);
        else unlinkedExternal.push(w);
      }
    } else {
      if (isEmb) linkedEmbedded.push(w);
      else linkedExternal.push(w);
    }
  }

  if (allowedSet) {
    const linked = [...linkedExternal, ...linkedEmbedded];
    return linked.length > 0 ? linked : [...unlinkedExternal, ...unlinkedEmbedded];
  }
  return [...linkedExternal, ...linkedEmbedded];
}

/**
 * Strictly selects a Solana wallet, preferring linked external -> linked embedded wallets
 * ahead of any unlinked browser extension when `allowedAddresses` is supplied.
 * NEVER falls back to an EVM wallet (`wallets[0]`).
 */
export function selectSolanaWallet(
  wallets: WalletLike[],
  allowedAddresses?: readonly string[],
): WalletLike | null {
  return selectAllSolanaWallets(wallets, allowedAddresses)[0] ?? null;
}

export function selectEthereumWallet(wallets: WalletLike[]): WalletLike | null {
  const ethWallets = wallets.filter((w) => {
    const addr = (w.address || w.walletAddress || "").trim();
    if (!addr) return false;
    return detectWalletChain(addr, w.chainType) === "ethereum";
  });
  return ethWallets.find((w) => !w.isEmbedded) ?? ethWallets[0] ?? null;
}

export function encodeErc20Transfer(toAddress: string, amountMicro: bigint): string {
  const addrHex = toAddress.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const amtHex = amountMicro.toString(16).padStart(64, "0");
  return `0xa9059cbb${addrHex}${amtHex}`;
}

export function encodeSplTransferData(amountMicro: bigint): Uint8Array {
  const buf = new Uint8Array(9);
  buf[0] = 3; // SPL Token Program opcode 3 = Transfer
  let rem = amountMicro;
  for (let i = 0; i < 8; i++) {
    buf[1 + i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return buf;
}

/**
 * Derives an Associated Token Account PDA for the canonical SPL Token Program + USDC mint.
 */
export async function deriveUsdcAta(ownerAddress: string) {
  const { PublicKey } = await import("@solana/web3.js");
  const ownerPk = new PublicKey(ownerAddress);
  const mintPk = new PublicKey(CANONICAL_SOLANA_USDC_MINT);
  const tokenProgramId = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const ataProgramId = new PublicKey(SPL_ATA_PROGRAM_ID);
  const [ata] = PublicKey.findProgramAddressSync(
    [ownerPk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
    ataProgramId,
  );
  return { ata, ownerPk, mintPk, tokenProgramId, ataProgramId };
}

/**
 * Creates a `CreateIdempotent` ATA instruction and an SPL `Transfer` instruction builder
 * bound to a payer (`fromPk`) and their USDC ATA (`fromAta`).
 */
export async function createSplUsdcInstructionBuilders(payerAddress: string) {
  const { PublicKey, TransactionInstruction } = await import("@solana/web3.js");
  const fromPk = new PublicKey(payerAddress);
  const mintPk = new PublicKey(CANONICAL_SOLANA_USDC_MINT);
  const tokenProgramId = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const ataProgramId = new PublicKey(SPL_ATA_PROGRAM_ID);
  const systemProgramId = new PublicKey(SOLANA_SYSTEM_PROGRAM_ID);

  const findAta = (ownerPk: InstanceType<typeof PublicKey>) =>
    PublicKey.findProgramAddressSync(
      [ownerPk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
      ataProgramId,
    )[0];

  const fromAta = findAta(fromPk);

  const makeCreateAtaIx = (
    ata: InstanceType<typeof PublicKey>,
    owner: InstanceType<typeof PublicKey>,
  ) =>
    new TransactionInstruction({
      programId: ataProgramId,
      keys: [
        { pubkey: fromPk, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: false, isWritable: false },
        { pubkey: mintPk, isSigner: false, isWritable: false },
        { pubkey: systemProgramId, isSigner: false, isWritable: false },
        { pubkey: tokenProgramId, isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]), // Associated Token Account Program opcode 1 = CreateIdempotent
    });

  const makeTransferIx = (destAta: InstanceType<typeof PublicKey>, amountMicro: bigint) =>
    new TransactionInstruction({
      programId: tokenProgramId,
      keys: [
        { pubkey: fromAta, isSigner: false, isWritable: true },
        { pubkey: destAta, isSigner: false, isWritable: true },
        { pubkey: fromPk, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(encodeSplTransferData(amountMicro)),
    });

  return { PublicKey, fromPk, fromAta, findAta, makeCreateAtaIx, makeTransferIx };
}

const ETH_TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;
const SOL_TX_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,100}$/;

/**
 * Returns the user's linked wallet addresses for the given chain using `collectLinkedWallets`.
 * When Privy `user.linkedAccounts` is populated, restricts to persisted linked accounts (and
 * embedded wallets) so unlinked browser-extension sessions cannot slip past ownership checks.
 */
export function getLinkedWalletAddressesForChain(
  user: AuthUserLike | null | undefined,
  wallets: WalletLike[],
  chain: "ethereum" | "solana",
): string[] {
  const collected = collectLinkedWallets(user ?? null, wallets);
  const authoritative = Array.isArray(user?.linkedAccounts)
    ? collected.filter((w) => w.isLinkedAccount || w.isEmbedded)
    : collected;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of authoritative) {
    if (w.chainType !== chain) continue;
    const addr = w.address.trim();
    if (!addr) continue;
    const key = chain === "ethereum" ? addr.toLowerCase() : addr;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(addr);
  }
  return out;
}

export function isWalletAddressLinkedForChain(
  chain: "ethereum" | "solana",
  address: string,
  linkedAddresses: readonly string[],
): boolean {
  const clean = (address || "").trim();
  if (!clean) return false;
  if (chain === "ethereum") {
    const target = clean.toLowerCase();
    return linkedAddresses.some((a) => a.trim().toLowerCase() === target);
  }
  return linkedAddresses.some((a) => a.trim() === clean);
}

/**
 * Ensures the injected Ethereum wallet is connected AND switched to Ethereum Mainnet (`0x1`),
 * verifies sender ownership against `allowedFromAddresses` when provided, and sends the ERC-20 USDC transfer.
 */
export async function sendEthereumUsdcTransfer(input: {
  recipientAddress: string;
  amountMicro: bigint;
  allowedFromAddresses?: readonly string[];
  unlinkedWalletMessage?: (activeAddress: string) => string;
  onAwaitingApproval?: () => void;
  noProviderMessage?: string;
}): Promise<string> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(input.recipientAddress)) {
    throw new Error("Invalid Ethereum USDC recipient address.");
  }
  const ethProvider = getInjectedEthereumProvider();
  if (!ethProvider) {
    throw new Error(
      input.noProviderMessage ??
        "No Ethereum browser wallet detected. Send USDC to the address below and paste the tx hash.",
    );
  }
  const accounts = (await ethProvider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const from = accounts?.[0];
  if (!from) throw new Error("No Ethereum account connected.");

  if (input.allowedFromAddresses !== undefined) {
    if (!isWalletAddressLinkedForChain("ethereum", from, input.allowedFromAddresses)) {
      throw new Error(
        input.unlinkedWalletMessage
          ? input.unlinkedWalletMessage(from)
          : `Active Ethereum wallet (${from}) is not linked to your account. Switch to a linked wallet or link this wallet first before sending USDC.`,
      );
    }
  }

  const currentChainId = String(
    (await ethProvider.request({ method: "eth_chainId" })) ?? "",
  ).toLowerCase();
  if (currentChainId !== "0x1") {
    try {
      await ethProvider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x1" }],
      });
    } catch {
      throw new Error(
        "Please switch your Ethereum wallet to Ethereum Mainnet (chain 0x1) to send USDC.",
      );
    }
    const switchedChainId = String(
      (await ethProvider.request({ method: "eth_chainId" })) ?? "",
    ).toLowerCase();
    if (switchedChainId !== "0x1") {
      throw new Error("Ethereum Mainnet (chain 0x1) is required to send USDC.");
    }
  }

  input.onAwaitingApproval?.();
  const txHash = (await ethProvider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: CANONICAL_ETHEREUM_USDC_CONTRACT,
        data: encodeErc20Transfer(input.recipientAddress, input.amountMicro),
        value: "0x0",
      },
    ],
  })) as string;

  return txHash;
}

export function txExplorerHref(chain?: string | null, rawTxHash?: string | null): string | null {
  const raw = (rawTxHash || "").trim();
  if (!raw || raw.startsWith("stripe:")) return null;
  if (raw.startsWith("sol:")) {
    const sig = raw.slice(4);
    return SOL_TX_SIG_RE.test(sig)
      ? `https://solscan.io/tx/${encodeURIComponent(sig)}`
      : null;
  }
  if (raw.startsWith("eth:")) {
    const hash = raw.slice(4);
    return ETH_TX_HASH_RE.test(hash)
      ? `https://etherscan.io/tx/${encodeURIComponent(hash)}`
      : null;
  }
  if (chain === "ethereum") {
    return ETH_TX_HASH_RE.test(raw)
      ? `https://etherscan.io/tx/${encodeURIComponent(raw)}`
      : null;
  }
  if (chain === "solana") {
    return SOL_TX_SIG_RE.test(raw)
      ? `https://solscan.io/tx/${encodeURIComponent(raw)}`
      : null;
  }
  if (ETH_TX_HASH_RE.test(raw)) {
    return `https://etherscan.io/tx/${encodeURIComponent(raw)}`;
  }
  if (SOL_TX_SIG_RE.test(raw)) {
    return `https://solscan.io/tx/${encodeURIComponent(raw)}`;
  }
  return null;
}

export function addressExplorerHref(
  chainType: "ethereum" | "solana",
  address: string,
): string {
  return chainType === "ethereum"
    ? `https://etherscan.io/address/${encodeURIComponent(address)}`
    : `https://solscan.io/account/${encodeURIComponent(address)}`;
}
