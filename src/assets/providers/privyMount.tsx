import { useEffect, useMemo, useRef } from "react";
import { encodeBase58 } from "@commentzrus/protocol-sdk/browser";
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
} from "../../lib/solanaRpc";
import { isEmbeddedWallet, walletDedupeKey } from "../../lib/walletNormalize";

function buildPrivyClientConfig(appId: string): PrivyClientConfig {
  const defaultRpcsPlugin = defaultSolanaRpcsPlugin();
  const defaultMainnet = defaultRpcsPlugin.getDefaultRpcs({ appId })["solana:mainnet"];
  const customRpc = (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
  const customWs = (import.meta.env.VITE_SOLANA_WS_URL as string | undefined)?.trim();
  // H-18: Never point Privy's internal RPC client at TopNews-API's Bearer-gated
  // `/wallets/solana-rpc` proxy (Privy does not attach TopNews Bearer headers);
  // use Privy's default RPC while app Connection calls continue via `/wallets/solana-rpc`.
  const rpc = customRpc
    ? createSolanaRpc(customRpc)
    : defaultMainnet?.rpc ??
      createSolanaRpc(
        `https://solana-mainnet.rpc.privy.systems?privyAppId=${encodeURIComponent(appId)}`,
      );
  const rpcSubscriptions = customWs
    ? createSolanaRpcSubscriptions(customWs)
    : defaultMainnet?.rpcSubscriptions ??
      createSolanaRpcSubscriptions(
        `wss://solana-mainnet.rpc.privy.systems?privyAppId=${encodeURIComponent(appId)}`,
      );

  return {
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
    plugins: [defaultRpcsPlugin],
    solana: {
      rpcs: {
        "solana:mainnet": {
          rpc,
          rpcSubscriptions,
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
}

function PrivyStateSync({
  onSync,
  onLoginComplete,
}: {
  onSync: (snapshot: PrivyBridgeSnapshot) => void;
  onLoginComplete: () => void;
}) {
  const {
    ready,
    authenticated,
    user,
    login,
    logout,
    linkWallet,
    unlinkWallet,
    linkTwitter,
    getAccessToken,
  } = usePrivyNative();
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
        if (
          acc?.type === "wallet" &&
          acc.address &&
          (acc.chainType === "solana" || acc.chainType === "ethereum")
        ) {
          linkedMetaByKey.set(walletDedupeKey(acc.address, acc.chainType), {
            walletClientType: acc.walletClientType,
            connectorType: acc.connectorType,
          });
        }
      }
    }

    for (const sw of solanaWallets) {
      if (!sw?.address) continue;
      const key = walletDedupeKey(sw.address, "solana");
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
      const isEmbedded = isEmbeddedWallet({
        walletClientType: clientType,
        connectorType,
      });
      const isLinkedAccount = Boolean(meta);
      mergedWallets.push({
        address: sw.address,
        walletAddress: sw.address,
        chainType: "solana",
        walletClientType: clientType,
        connectorType,
        isEmbedded,
        isLinkedAccount,
        signerSource: "live",
        signerRef: sw,
        signTransaction: async (tx) => {
          if (!isEmbedded) {
            const found = getInjectedSolanaProvider(sw.address, clientType);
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
      const key = walletDedupeKey(ew.address, "ethereum");
      if (seenAddresses.has(key)) continue;
      seenAddresses.add(key);
      const meta = linkedMetaByKey.get(key);
      const clientType = meta?.walletClientType || ew.walletClientType || "ethereum";
      const connectorType = meta?.connectorType || ew.connectorType;
      const isEmbedded = isEmbeddedWallet({
        walletClientType: clientType,
        connectorType,
      });
      const isLinkedAccount = Boolean(meta);
      mergedWallets.push({
        address: ew.address,
        walletAddress: ew.address,
        chainType: "ethereum",
        walletClientType: clientType,
        connectorType,
        isEmbedded,
        isLinkedAccount,
        signerSource: "live",
        signerRef: ew,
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
          const key = walletDedupeKey(acc.address, acc.chainType);
          if (seenAddresses.has(key)) continue;
          seenAddresses.add(key);
          const clientType = acc.walletClientType || acc.chainType;
          const isEmbedded = isEmbeddedWallet({
            walletClientType: clientType,
            connectorType: acc.connectorType,
          });
          const expectedAddress = acc.address;
          const hasLinkedSolanaSigner = acc.chainType === "solana" && !isEmbedded;
          mergedWallets.push({
            address: expectedAddress,
            walletAddress: expectedAddress,
            chainType: acc.chainType,
            walletClientType: clientType,
            connectorType: acc.connectorType,
            isEmbedded,
            isLinkedAccount: true,
            signerSource: hasLinkedSolanaSigner ? "linked" : "none",
            signerRef: `linked:${expectedAddress}`,
            ...(hasLinkedSolanaSigner
              ? {
                  signTransaction: async (tx) => {
                    const found = getInjectedSolanaProvider(expectedAddress, clientType);
                    if (!found?.provider?.signTransaction) {
                      throw new Error(
                        "Phantom / Solflare / Backpack extension was not detected in this browser window. Unlock your extension and refresh.",
                      );
                    }
                    const connectedAddr =
                      found.provider.publicKey?.toBase58() ||
                      (await connectInjectedSolanaProvider(found.provider, false)) ||
                      null;
                    if (!connectedAddr || connectedAddr !== expectedAddress) {
                      throw new Error(
                        `Active ${found.label} wallet (${connectedAddr || "none"}) does not match linked wallet ${expectedAddress}. Switch accounts in your wallet extension and retry.`,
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

    // M-23 + H-9: Require a live signer (`signerSource === "live"`) belonging to an embedded or
    // linked account before skipping `createSolanaWallet()` or using default Solana signing.
    const isAuthorizedWallet = (w: WalletLike) => Boolean(w.isEmbedded || w.isLinkedAccount);
    const firstSolanaWallet =
      mergedWallets.find(
        (w) => w.chainType === "solana" && w.signerSource === "live" && isAuthorizedWallet(w),
      ) ?? null;
    const firstAnySolanaWallet =
      firstSolanaWallet ??
      mergedWallets.find((w) => w.chainType === "solana" && isAuthorizedWallet(w)) ??
      null;
    const firstSolanaAddress = firstSolanaWallet?.address ?? null;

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
      linkTwitter: () => {
        linkTwitter();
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
        const requestedAddr = options?.address?.trim();
        const authorizedSolanaWallets = mergedWallets.filter(
          (w) => w.chainType === "solana" && isAuthorizedWallet(w),
        );
        const hasAnySolanaWallet = authorizedSolanaWallets.length > 0;
        const hasAnyEvmWallet = mergedWallets.some(
          (w) => w.chainType === "ethereum" && isAuthorizedWallet(w),
        );
        const isEvmRequest = requestedAddr
          ? requestedAddr.startsWith("0x")
          : !hasAnySolanaWallet && hasAnyEvmWallet;

        if (!isEvmRequest) {
          const matchingSolana = requestedAddr
            ? solanaWallets.find((w) => w.address === requestedAddr)
            : firstSolanaWallet
              ? solanaWallets.find((w) => w.address === firstSolanaWallet.address)
              : undefined;

          if (matchingSolana) {
            const { signature } = await signSolanaMessage({
              message: msgBytes,
              wallet: matchingSolana,
              options: options?.uiOptions ? { uiOptions: options.uiOptions } : undefined,
            });
            return { signature: encodeBase58(signature) };
          }

          // Linked external Solana provider fallback when Privy's Wallet Standard session
          // hasn't hydrated the extension yet. Never fall back to an arbitrary injected
          // browser extension when `expectedSolAddr` is null (H-9).
          const targetLinkedWallet = requestedAddr
            ? mergedWallets.find(
                (w) => w.chainType === "solana" && w.address === requestedAddr,
              )
            : firstAnySolanaWallet;
          const expectedSolAddr = requestedAddr || targetLinkedWallet?.address || null;
          if (expectedSolAddr) {
            const found = getInjectedSolanaProvider(
              expectedSolAddr,
              targetLinkedWallet?.walletClientType,
            );
            if (found?.provider?.signMessage) {
              const connectedAddr =
                found.provider.publicKey?.toBase58() ||
                (await connectInjectedSolanaProvider(found.provider, false).catch(() => null));
              if (connectedAddr && connectedAddr === expectedSolAddr) {
                const signed = await found.provider.signMessage(msgBytes, "utf8");
                const sigBytes = signed instanceof Uint8Array ? signed : signed.signature;
                return { signature: encodeBase58(sigBytes) };
              }
            }
          }

          throw new Error(
            requestedAddr
              ? `Requested Solana wallet (${requestedAddr}) is not connected.`
              : "Solana wallet not connected",
          );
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
    linkTwitter,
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
  const config = useMemo(() => buildPrivyClientConfig(appId), [appId]);
  return (
    <PrivyProvider appId={appId} config={config}>
      <PrivyStateSync onSync={onSync} onLoginComplete={onLoginComplete} />
    </PrivyProvider>
  );
}
