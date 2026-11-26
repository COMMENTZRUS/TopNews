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
  toSolanaWalletConnectors,
  useCreateWallet as useCreateSolanaWallet,
  useSignMessage as usePrivySolanaSignMessage,
  useSignTransaction as usePrivySolanaSignTransaction,
  useWallets as usePrivySolanaWallets,
} from "@privy-io/react-auth/solana";
import type { AuthUserLike, PrivyBridgeSnapshot, WalletLike } from "./authBridge";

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
  externalWallets: {
    solana: {
      connectors: toSolanaWalletConnectors(),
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
  const { ready, authenticated, user, login, logout, linkWallet, getAccessToken } = usePrivyNative();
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

    for (const sw of solanaWallets) {
      if (!sw?.address || seenAddresses.has(sw.address)) continue;
      seenAddresses.add(sw.address);
      mergedWallets.push({
        address: sw.address,
        walletAddress: sw.address,
        chainType: "solana",
        signTransaction: async (tx) => {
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

    // Fallback: include any linked Solana or Ethereum wallet from Privy user.linkedAccounts
    const linkedAccounts = (
      user as { linkedAccounts?: Array<{ type?: string; chainType?: string; address?: string }> } | null
    )?.linkedAccounts;
    if (Array.isArray(linkedAccounts)) {
      for (const acc of linkedAccounts) {
        if (
          acc?.type === "wallet" &&
          (acc.chainType === "solana" || acc.chainType === "ethereum") &&
          acc.address &&
          !seenAddresses.has(acc.address)
        ) {
          seenAddresses.add(acc.address);
          mergedWallets.push({
            address: acc.address,
            walletAddress: acc.address,
            chainType: acc.chainType,
          });
        }
      }
    }

    for (const ew of evmWallets) {
      if (!ew?.address || seenAddresses.has(ew.address)) continue;
      seenAddresses.add(ew.address);
      mergedWallets.push({
        address: ew.address,
        walletAddress: ew.address,
        chainType: "ethereum",
      });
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
      linkWallet: () => {
        linkWallet({ walletChainType: "ethereum-and-solana" });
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
          const matchingSolana =
            (requestedAddr
              ? solanaWallets.find((w) => w.address === requestedAddr)
              : undefined) ?? solanaWallets[0];

          if (!matchingSolana) {
            throw new Error("Solana wallet not connected");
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
