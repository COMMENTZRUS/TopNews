import { useEffect, useRef } from "react";
import {
  PrivyProvider,
  useLogin as usePrivyLogin,
  usePrivy as usePrivyNative,
  useSignMessage as usePrivyEvmSignMessage,
  useWallets as usePrivyEvmWallets,
  type PrivyClientConfig,
} from "@privy-io/react-auth";
import {
  defaultSolanaRpcsPlugin,
  toSolanaWalletConnectors,
  useCreateWallet as useCreateSolanaWallet,
  useSignMessage as usePrivySolanaSignMessage,
  useSignTransaction as usePrivySolanaSignTransaction,
  useWallets as usePrivySolanaWallets,
} from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import type { AuthUserLike, PrivyBridgeSnapshot, WalletLike } from "./authBridge";
import {
  connectInjectedSolanaProvider,
  getInjectedSolanaProvider,
  getSolanaRpcEndpoint,
} from "../../lib/solanaRpc";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

const privyClientConfig: PrivyClientConfig = {
  appearance: {
    theme: "light",
    accentColor: "#676FFF",
    logo:
      typeof window !== "undefined"
        ? `${window.location.origin}/tpp.png`
        : "https://topnews.network/tpp.png",
    walletChainType: "ethereum-and-solana",
    showWalletLoginFirst: false,
    walletList: [
      "metamask",
      "coinbase_wallet",
      "rainbow",
      "phantom",
      "solflare",
      "backpack",
      "detected_ethereum_wallets",
      "detected_solana_wallets",
    ],
  },
  loginMethods: ["email"],
  plugins: [defaultSolanaRpcsPlugin()],
  solana: {
    rpcs: {
      "solana:mainnet": {
        rpc: createSolanaRpc(getSolanaRpcEndpoint()),
        rpcSubscriptions: createSolanaRpcSubscriptions("wss://api.mainnet-beta.solana.com"),
        blockExplorerUrl: "https://solscan.io",
      },
    },
  },
  externalWallets: {
    solana: {
      connectors: toSolanaWalletConnectors({ shouldAutoConnect: true }),
    },
  },
  embeddedWallets: {
    ethereum: {
      createOnLogin: "users-without-wallets",
    },
    solana: {
      createOnLogin: "users-without-wallets",
    },
  },
};

function PrivyStateSync({
  onSync,
  onLoginComplete,
}: {
  onSync: (snapshot: PrivyBridgeSnapshot) => void;
  onLoginComplete: () => void;
}) {
  const { ready, authenticated, user, login, logout, linkWallet, unlinkWallet, getAccessToken } =
    usePrivyNative();
  const { wallets: evmWallets } = usePrivyEvmWallets();
  const { wallets: solanaWallets } = usePrivySolanaWallets();
  const { createWallet: createSolanaWallet } = useCreateSolanaWallet();
  const { signMessage: signEvmMessage } = usePrivyEvmSignMessage();
  const { signMessage: signSolanaMessage } = usePrivySolanaSignMessage();
  const { signTransaction: signSolanaTransaction } = usePrivySolanaSignTransaction();
  const onCompleteRef = useRef(onLoginComplete);
  onCompleteRef.current = onLoginComplete;

  usePrivyLogin({
    onComplete: () => {
      onCompleteRef.current();
    },
  });

  useEffect(() => {
    const mergedWallets: WalletLike[] = [];
    const seenAddresses = new Set<string>();
    const normalizeSeenKey = (addr: string, chain: string) =>
      chain === "ethereum" ? addr.toLowerCase() : addr;

    const linkedAccounts = (
      user as {
        linkedAccounts?: Array<{
          type?: string;
          chainType?: string;
          address?: string;
          walletClientType?: string;
          connectorType?: string;
        }>;
      } | null
    )?.linkedAccounts;

    const linkedMetaByKey = new Map<
      string,
      { walletClientType?: string; connectorType?: string }
    >();
    if (Array.isArray(linkedAccounts)) {
      for (const acc of linkedAccounts) {
        if (acc?.type === "wallet" && acc.address && acc.chainType) {
          linkedMetaByKey.set(normalizeSeenKey(acc.address, acc.chainType), {
            walletClientType: acc.walletClientType,
            connectorType: acc.connectorType,
          });
        }
      }
    }

    for (const sw of solanaWallets) {
      if (!sw?.address) continue;
      const key = normalizeSeenKey(sw.address, "solana");
      if (seenAddresses.has(key)) continue;
      seenAddresses.add(key);
      const meta = linkedMetaByKey.get(key);
      const swMeta = sw as unknown as {
        standardWallet?: { name?: string };
        walletClientType?: string;
        connectorType?: string;
      };
      const clientType =
        meta?.walletClientType ||
        swMeta.walletClientType ||
        swMeta.standardWallet?.name ||
        "solana";
      const connectorType = meta?.connectorType || swMeta.connectorType;
      const isEmbedded =
        clientType === "privy" ||
        clientType === "privy-v2" ||
        connectorType === "embedded";
      mergedWallets.push({
        address: sw.address,
        walletAddress: sw.address,
        chainType: "solana",
        walletClientType: clientType,
        connectorType,
        isEmbedded,
        signTransaction: async (tx) => {
          if (!isEmbedded) {
            const found = getInjectedSolanaProvider();
            if (found?.provider?.signTransaction) {
              const addr =
                found.provider.publicKey?.toBase58() ||
                (await connectInjectedSolanaProvider(found.provider, false).catch(() => null));
              if (addr && addr === sw.address) {
                return found.provider.signTransaction(tx);
              }
            }
          }
          const { Transaction } = await import("@solana/web3.js");
          const rawBytes = tx.serialize({
            requireAllSignatures: false,
            verifySignatures: false,
          });
          const res = await signSolanaTransaction({
            transaction: new Uint8Array(rawBytes),
            wallet: sw,
            chain: "solana:mainnet",
          });
          return Transaction.from(res.signedTransaction);
        },
      });
    }

    for (const ew of evmWallets) {
      if (!ew?.address) continue;
      const key = normalizeSeenKey(ew.address, "ethereum");
      if (seenAddresses.has(key)) continue;
      seenAddresses.add(key);
      const meta = linkedMetaByKey.get(key);
      const clientType = meta?.walletClientType || ew.walletClientType || "ethereum";
      const connectorType = meta?.connectorType || ew.connectorType;
      const isEmbedded =
        clientType === "privy" ||
        clientType === "privy-v2" ||
        connectorType === "embedded";
      mergedWallets.push({
        address: ew.address,
        walletAddress: ew.address,
        chainType: "ethereum",
        walletClientType: clientType,
        connectorType,
        isEmbedded,
      });
    }

    // Include every linked Solana or Ethereum wallet persisted on Privy user.linkedAccounts
    if (Array.isArray(linkedAccounts)) {
      for (const acc of linkedAccounts) {
        if (
          acc?.type === "wallet" &&
          (acc.chainType === "solana" || acc.chainType === "ethereum") &&
          acc.address
        ) {
          const key = normalizeSeenKey(acc.address, acc.chainType);
          if (seenAddresses.has(key)) continue;
          seenAddresses.add(key);
          const expectedAddr = acc.address;
          const clientType = acc.walletClientType || acc.chainType;
          const isEmbedded =
            clientType === "privy" ||
            clientType === "privy-v2" ||
            acc.connectorType === "embedded";
          mergedWallets.push({
            address: expectedAddr,
            walletAddress: expectedAddr,
            chainType: acc.chainType,
            walletClientType: clientType,
            connectorType: acc.connectorType,
            isEmbedded,
            ...(acc.chainType === "solana" && !isEmbedded
              ? {
                  signTransaction: async (tx) => {
                    const found = getInjectedSolanaProvider();
                    if (!found?.provider?.signTransaction) {
                      throw new Error(
                        "Phantom / Solflare extension was not detected in this browser window. Unlock your extension and refresh.",
                      );
                    }
                    const connectedAddr =
                      (await connectInjectedSolanaProvider(found.provider, false)) ||
                      found.provider.publicKey?.toBase58() ||
                      null;
                    if (!connectedAddr || connectedAddr !== expectedAddr) {
                      throw new Error(
                        `Connected ${found.label} account (${connectedAddr ? `${connectedAddr.slice(0, 4)}…${connectedAddr.slice(-4)}` : "none"}) does not match linked Solana wallet (${expectedAddr.slice(0, 4)}…${expectedAddr.slice(-4)}). Switch accounts in ${found.label} and try again.`,
                      );
                    }
                    return found.provider.signTransaction(tx);
                  },
                }
              : {}),
          });
        }
      }
    }

    const firstSolanaAddress =
      mergedWallets.find((w) => w.chainType === "solana")?.address ?? null;

    onSync({
      ready,
      authenticated,
      user: (user as AuthUserLike | null) ?? null,
      wallets: mergedWallets,
      login,
      logout,
      linkWallet: (chainType) => {
        const resolved =
          chainType === "ethereum-only" ||
          chainType === "solana-only" ||
          chainType === "ethereum-and-solana"
            ? chainType
            : "ethereum-and-solana";
        linkWallet({ walletChainType: resolved });
      },
      unlinkWallet: async (address: string) => {
        await unlinkWallet(address);
      },
      getAccessToken,
      ensureSolanaWallet: async () => {
        if (firstSolanaAddress) return firstSolanaAddress;
        if (!authenticated) return null;
        try {
          const { wallet } = await createSolanaWallet();
          return wallet?.address ?? null;
        } catch {
          return null;
        }
      },
      signMessage: async (input, options) => {
        const msgBytes = new TextEncoder().encode(input.message);
        const requestedAddr = options?.address;
        const isEvmRequest = Boolean(requestedAddr && requestedAddr.startsWith("0x"));

        if (!isEvmRequest) {
          const matchingSolana = requestedAddr
            ? solanaWallets.find((w) => w.address === requestedAddr)
            : solanaWallets[0];

          if (!matchingSolana) {
            throw new Error(
              requestedAddr
                ? `Requested Solana wallet (${requestedAddr.slice(0, 4)}…${requestedAddr.slice(-4)}) is not connected.`
                : "Solana wallet not connected",
            );
          }

          const { signature } = await signSolanaMessage({
            message: msgBytes,
            wallet: matchingSolana,
            options: options?.uiOptions ? { uiOptions: options.uiOptions } : undefined,
          });
          return { signature: encodeBase58(signature) };
        }

        const res = await signEvmMessage(input, options);
        return { signature: res.signature };
      },
    });
  }, [
    ready,
    authenticated,
    user,
    evmWallets,
    solanaWallets,
    createSolanaWallet,
    login,
    logout,
    linkWallet,
    unlinkWallet,
    getAccessToken,
    signEvmMessage,
    signSolanaMessage,
    signSolanaTransaction,
    onSync,
  ]);

  return null;
}

export default function PrivyAuthMount({
  appId,
  onSync,
  onLoginComplete,
}: {
  appId: string;
  onSync: (snapshot: PrivyBridgeSnapshot) => void;
  onLoginComplete: () => void;
}) {
  return (
    <PrivyProvider appId={appId} config={privyClientConfig}>
      <PrivyStateSync onSync={onSync} onLoginComplete={onLoginComplete} />
    </PrivyProvider>
  );
}
