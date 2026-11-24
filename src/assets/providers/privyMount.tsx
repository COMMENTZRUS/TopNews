import { useEffect, useRef } from "react";
import {
  PrivyProvider,
  useLogin as usePrivyLogin,
  usePrivy as usePrivyNative,
  useSignMessage as usePrivySignMessage,
  useWallets as usePrivyWallets,
  type PrivyClientConfig,
} from "@privy-io/react-auth";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import type { AuthUserLike, PrivyBridgeSnapshot, WalletLike } from "./authBridge";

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
  const { wallets } = usePrivyWallets();
  const { signMessage } = usePrivySignMessage();
  const onCompleteRef = useRef(onLoginComplete);
  onCompleteRef.current = onLoginComplete;

  usePrivyLogin({
    onComplete: () => {
      onCompleteRef.current();
    },
  });

  useEffect(() => {
    onSync({
      ready,
      authenticated,
      user: (user as AuthUserLike | null) ?? null,
      wallets: (wallets as unknown as WalletLike[]) ?? [],
      login,
      logout,
      getAccessToken,
      signMessage: async (input, options) => {
        const res = await signMessage(input, options);
        return { signature: res.signature };
      },
    });
  }, [ready, authenticated, user, wallets, login, logout, getAccessToken, signMessage, onSync]);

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
