import {
  PrivyProvider,
  type PrivyClientConfig,
} from "@privy-io/react-auth";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { getResolvedPrivyAppId } from "../../lib/privyAppId";

const privyClientConfig: PrivyClientConfig = {
  appearance: {
    theme: "light",
    accentColor: "#676FFF",
    logo: "https://s3.amazonaws.com/pix.iemoji.com/images/emoji/apple/ios-12/256/up-arrow.png",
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

export default function Providers({ children }: { children: React.ReactNode }) {
  const privyAppId = getResolvedPrivyAppId();

  if (!privyAppId) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn(
        "[privy] Set VITE_PRIVY_APP_ID or NEXT_PUBLIC_PRIVY_APP_ID, or clear VITE_DISABLE_PRIVY. Auth is off until then.",
      );
    }
    return <>{children}</>;
  }

  return (
    <PrivyProvider appId={privyAppId} config={privyClientConfig}>
      {children}
    </PrivyProvider>
  );
}
