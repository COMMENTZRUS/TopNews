import type { AuthUserLike, WalletLike } from "../assets/providers/authBridge";

export type WalletChain = "ethereum" | "solana";

export interface NormalizedWallet {
  address: string;
  chainType: WalletChain;
  walletClientType: string;
  isEmbedded: boolean;
  isLinkedAccount: boolean;
}

export function detectWalletChain(address: string, chainType?: string): WalletChain {
  if (chainType === "solana") return "solana";
  if (chainType === "ethereum") return "ethereum";
  return address.trim().startsWith("0x") ? "ethereum" : "solana";
}

export function isEmbeddedWallet(meta: {
  isEmbedded?: boolean;
  walletClientType?: string;
  connectorType?: string;
}): boolean {
  const client = (meta.walletClientType || "").toLowerCase();
  return Boolean(
    meta.isEmbedded ||
      client === "privy" ||
      client === "privy-v2" ||
      meta.connectorType === "embedded",
  );
}

export function walletDedupeKey(address: string, chainType: WalletChain): string {
  return chainType === "ethereum" ? `eth:${address.toLowerCase()}` : `sol:${address}`;
}

/**
 * Collects and deduplicates all Ethereum & Solana wallets from both Privy persisted
 * `user.linkedAccounts` and active session `wallets`, sorting external wallets before embedded.
 */
export function collectLinkedWallets(
  user: AuthUserLike | null,
  wallets: WalletLike[],
): NormalizedWallet[] {
  const byKey = new Map<string, NormalizedWallet>();

  if (Array.isArray(user?.linkedAccounts)) {
    for (const acc of user.linkedAccounts) {
      if ((acc?.type || "").toLowerCase() !== "wallet" || !acc.address?.trim()) continue;
      const addr = acc.address.trim();
      const chain = detectWalletChain(addr, acc.chainType);
      const client = acc.walletClientType || chain;
      const embedded = isEmbeddedWallet({
        walletClientType: client,
        connectorType: acc.connectorType,
      });
      const key = walletDedupeKey(addr, chain);
      if (!byKey.has(key)) {
        byKey.set(key, {
          address: addr,
          chainType: chain,
          walletClientType: client,
          isEmbedded: embedded,
          isLinkedAccount: true,
        });
      }
    }
  }

  for (const w of wallets) {
    const addr = (w.address || w.walletAddress || "").trim();
    if (!addr) continue;
    const chain = detectWalletChain(addr, w.chainType);
    const key = walletDedupeKey(addr, chain);
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.isEmbedded && w.walletClientType && existing.walletClientType === chain) {
        existing.walletClientType = w.walletClientType;
      }
      continue;
    }
    const client = w.walletClientType || chain;
    const embedded = isEmbeddedWallet({
      isEmbedded: w.isEmbedded,
      walletClientType: client,
      connectorType: w.connectorType,
    });
    byKey.set(key, {
      address: addr,
      chainType: chain,
      walletClientType: client,
      isEmbedded: embedded,
      isLinkedAccount: false,
    });
  }

  if (user?.wallet?.address?.trim()) {
    const addr = user.wallet.address.trim();
    const chain = detectWalletChain(addr);
    const key = walletDedupeKey(addr, chain);
    if (!byKey.has(key)) {
      byKey.set(key, {
        address: addr,
        chainType: chain,
        walletClientType: chain,
        isEmbedded: false,
        isLinkedAccount: true,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isEmbedded !== b.isEmbedded) return a.isEmbedded ? 1 : -1;
    if (a.chainType !== b.chainType) return a.chainType === "ethereum" ? -1 : 1;
    return a.address.localeCompare(b.address);
  });
}
