import { describe, expect, it } from "vitest";
import type { WalletLike } from "../assets/providers/authBridge";
import { selectAllSolanaWallets, selectSolanaWallet } from "./usdcTransfers";

const SOL_EXT_1 = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const SOL_EXT_2 = "BMMHr7M6s9HWbtFQchudvARE19AWzNyixzg7v6Dti3J";
const SOL_EMB_1 = "5wHkEuLUCebJJ99fTbCqDJsHd6sY2ydfabcUTSb1y8uK";
const ETH_EXT = "0x1111111111111111111111111111111111111111";

describe("selectAllSolanaWallets & selectSolanaWallet (M-11)", () => {
  it("returns all deduplicated Solana wallets prioritizing external over embedded and excluding EVM", () => {
    const wallets: WalletLike[] = [
      { address: ETH_EXT, chainType: "ethereum", isEmbedded: false },
      { address: SOL_EMB_1, chainType: "solana", isEmbedded: true, walletClientType: "privy" },
      { address: SOL_EXT_1, chainType: "solana", isEmbedded: false, walletClientType: "phantom" },
      // Duplicate of SOL_EXT_1 marked embedded should NOT demote the external entry
      { address: SOL_EXT_1, chainType: "solana", isEmbedded: true, walletClientType: "privy" },
      { address: SOL_EXT_2, chainType: "solana", isEmbedded: false, walletClientType: "solflare" },
    ];

    const selected = selectAllSolanaWallets(wallets);
    expect(selected.map((w) => w.address)).toEqual([SOL_EXT_1, SOL_EXT_2, SOL_EMB_1]);
    expect(selectSolanaWallet(wallets)?.address).toBe(SOL_EXT_1);
  });

  it("upgrades duplicate Solana address when external version appears after embedded", () => {
    const signTx = async (tx: unknown) => tx;
    const wallets: WalletLike[] = [
      { address: SOL_EXT_1, chainType: "solana", isEmbedded: true, walletClientType: "privy" },
      {
        address: SOL_EXT_1,
        chainType: "solana",
        isEmbedded: false,
        walletClientType: "phantom",
        signTransaction: signTx as WalletLike["signTransaction"],
      },
    ];

    const selected = selectAllSolanaWallets(wallets);
    expect(selected).toHaveLength(1);
    expect(selected[0].isEmbedded).toBe(false);
    expect(selected[0].signTransaction).toBe(signTx);
  });

  it("never falls back to an EVM wallet when no Solana wallet exists", () => {
    const wallets: WalletLike[] = [
      { address: ETH_EXT, chainType: "ethereum", isEmbedded: false },
    ];
    expect(selectAllSolanaWallets(wallets)).toEqual([]);
    expect(selectSolanaWallet(wallets)).toBeNull();
  });
});
