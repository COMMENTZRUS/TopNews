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
  useConnectedStandardWallets,
  useSignMessage as usePrivySolanaSignMessage,
  useSolanaWallets,
  useStandardSignMessage,
  useStandardSignTransaction,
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
    walletChainType: "solana-only",
    showWalletLoginFirst: true,
    walletList: ["phantom", "solflare", "backpack", "detected_solana_wallets"],
  },
  loginMethods: ["wallet", "email", "twitter", "farcaster"],
  externalWallets: {
    solana: {
      connectors: toSolanaWalletConnectors(),
    },
  },
  embeddedWallets: {
    createOnLogin: "users-without-wallets",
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
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivyNative();
  const { wallets: evmWallets } = usePrivyEvmWallets();
  const { wallets: standardSolanaWallets } = useConnectedStandardWallets();
  const { wallets: legacySolanaWallets, createWallet: createSolanaWallet } = useSolanaWallets();
  const { signMessage: signEvmMessage } = usePrivyEvmSignMessage();
  const { signMessage: signStandardSolanaMessage } = useStandardSignMessage();
  const { signMessage: signPrivySolanaMessage } = usePrivySolanaSignMessage();
  const { signTransaction: signStandardSolanaTransaction } = useStandardSignTransaction();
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

    for (const sw of standardSolanaWallets) {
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
          const res = await signStandardSolanaTransaction({
            transaction: new Uint8Array(rawBytes),
            wallet: sw,
            chain: "solana:mainnet",
          });
          return Transaction.from(res.signedTransaction);
        },
      });
    }

    for (const lw of legacySolanaWallets) {
      if (!lw?.address || seenAddresses.has(lw.address)) continue;
      seenAddresses.add(lw.address);
      const lwTyped = lw as unknown as WalletLike;
      mergedWallets.push({
        address: lw.address,
        walletAddress: lw.address,
        chainType: "solana",
        signTransaction: lwTyped.signTransaction,
      });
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

    onSync({
      ready,
      authenticated,
      user: (user as AuthUserLike | null) ?? null,
      wallets: mergedWallets,
      login,
      logout,
      getAccessToken,
      ensureSolanaWallet: async () => {
        const existing =
          standardSolanaWallets[0]?.address ??
          legacySolanaWallets[0]?.address ??
          null;
        if (existing) return existing;
        if (!authenticated) return null;
        try {
          const created = await createSolanaWallet();
          return (created as { address?: string })?.address ?? null;
        } catch {
          return null;
        }
      },
      signMessage: async (input, options) => {
        const msgBytes = new TextEncoder().encode(input.message);
        const requestedAddr = options?.address;

        const matchingStandard =
          (requestedAddr
            ? standardSolanaWallets.find((w) => w.address === requestedAddr)
            : undefined) ?? standardSolanaWallets[0];

        if (matchingStandard && (!requestedAddr || !requestedAddr.startsWith("0x"))) {
          const { signature } = await signStandardSolanaMessage({
            message: msgBytes,
            wallet: matchingStandard,
            options: options?.uiOptions ? { uiOptions: options.uiOptions } : undefined,
          });
          return { signature: encodeBase58(signature) };
        }

        const matchingLegacySolana =
          (requestedAddr
            ? legacySolanaWallets.find((w) => w.address === requestedAddr)
            : undefined) ?? legacySolanaWallets[0];

        if (matchingLegacySolana && (!requestedAddr || !requestedAddr.startsWith("0x"))) {
          const sigBytes = await signPrivySolanaMessage({
            message: msgBytes,
            options: {
              address: matchingLegacySolana.address,
              ...(options?.uiOptions ? { uiOptions: options.uiOptions } : {}),
            },
          });
          return { signature: encodeBase58(sigBytes) };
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
    standardSolanaWallets,
    legacySolanaWallets,
    createSolanaWallet,
    login,
    logout,
    getAccessToken,
    signEvmMessage,
    signStandardSolanaMessage,
    signPrivySolanaMessage,
    signStandardSolanaTransaction,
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
