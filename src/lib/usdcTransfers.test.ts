import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthUserLike, WalletLike } from "../assets/providers/authBridge";
import {
  getLinkedWalletAddressesForChain,
  isWalletAddressLinkedForChain,
  selectAllSolanaWallets,
  selectSolanaWallet,
  sendEthereumUsdcTransfer,
  txExplorerHref,
} from "./usdcTransfers";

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

describe("H-16 linked wallet pre-sign checks & L-9 txExplorerHref validation", () => {
  afterEach(() => {
    delete (window as unknown as { ethereum?: unknown }).ethereum;
    vi.restoreAllMocks();
  });

  it("H-16: blocks unlinked window.ethereum active account BEFORE eth_sendTransaction", async () => {
    const requestMock = vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_requestAccounts") return ["0x2222222222222222222222222222222222222222"];
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_sendTransaction") return "0x" + "a".repeat(64);
      return null;
    });
    (window as unknown as { ethereum: { request: typeof requestMock } }).ethereum = {
      request: requestMock,
    };

    const user: AuthUserLike = {
      id: "did:privy:u1",
      linkedAccounts: [
        { type: "wallet", chainType: "ethereum", address: ETH_EXT },
      ],
    };
    const linkedEth = getLinkedWalletAddressesForChain(user, [
      // Unlinked extension wallet present in session wallets must be excluded when linkedAccounts exists
      { address: "0x2222222222222222222222222222222222222222", chainType: "ethereum", isEmbedded: false },
    ], "ethereum");
    expect(linkedEth).toEqual([ETH_EXT]);
    expect(isWalletAddressLinkedForChain("ethereum", ETH_EXT.toUpperCase(), linkedEth)).toBe(true);
    expect(
      isWalletAddressLinkedForChain("ethereum", "0x2222222222222222222222222222222222222222", linkedEth),
    ).toBe(false);

    await expect(
      sendEthereumUsdcTransfer({
        recipientAddress: "0x3333333333333333333333333333333333333333",
        amountMicro: 10_000_000n,
        allowedFromAddresses: linkedEth,
      }),
    ).rejects.toThrow(/not linked/i);

    // Must NEVER broadcast eth_sendTransaction!
    expect(requestMock.mock.calls.map((c) => c[0].method)).toEqual(["eth_requestAccounts"]);

    // When active account matches linked wallet (case-insensitively), eth_sendTransaction succeeds
    requestMock.mockImplementation(async ({ method }: { method: string }) => {
      if (method === "eth_requestAccounts") return [ETH_EXT.toUpperCase()];
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_sendTransaction") return "0x" + "b".repeat(64);
      return null;
    });
    const txHash = await sendEthereumUsdcTransfer({
      recipientAddress: "0x3333333333333333333333333333333333333333",
      amountMicro: 10_000_000n,
      allowedFromAddresses: linkedEth,
    });
    expect(txHash).toBe("0x" + "b".repeat(64));
  });

  it("L-9: enforces strict ETH & SOL tx hash regexes in txExplorerHref", () => {
    const validEth = "0x" + "a1".repeat(32);
    const validSol = "5".repeat(88);

    expect(txExplorerHref("ethereum", validEth)).toBe(`https://etherscan.io/tx/${validEth}`);
    expect(txExplorerHref(null, `eth:${validEth}`)).toBe(`https://etherscan.io/tx/${validEth}`);
    expect(txExplorerHref("solana", validSol)).toBe(`https://solscan.io/tx/${validSol}`);
    expect(txExplorerHref(null, `sol:${validSol}`)).toBe(`https://solscan.io/tx/${validSol}`);

    // Malformed hashes MUST fail closed even with chain hint or prefix
    expect(txExplorerHref("ethereum", "not-a-hash")).toBeNull();
    expect(txExplorerHref("ethereum", "0x1234")).toBeNull();
    expect(txExplorerHref(null, "eth:../address/0x123")).toBeNull();
    expect(txExplorerHref("solana", "short-sig")).toBeNull();
    expect(txExplorerHref(null, "sol:invalid/path?x=1")).toBeNull();
    expect(txExplorerHref("solana", "stripe:cs_123")).toBeNull();
  });
});
