import { PrivyProvider } from "@privy-io/react-auth";
import { getResolvedPrivyAppId } from "../../lib/privyAppId";

export default function Providers({ children }: { children: React.ReactNode }) {
  const privyAppId = getResolvedPrivyAppId();

  if (!privyAppId) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn(
        "[privy] Set VITE_PRIVY_APP_ID or NEXT_PUBLIC_PRIVY_APP_ID (Privy dashboard App ID). Auth UI is disabled until then.",
      );
    }
    return <>{children}</>;
  }

  return (
    <PrivyProvider
      appId={privyAppId}
      config={{
        appearance: {
          theme: "light",
          accentColor: "#676FFF",
          logo: "https://s3.amazonaws.com/pix.iemoji.com/images/emoji/apple/ios-12/256/up-arrow.png",
          walletChainType: "ethereum-only",
          showWalletLoginFirst: true,
        },
        embeddedWallets: {
          createOnLogin: "users-without-wallets",
        },
        loginMethods: ["wallet", "email", "farcaster"],
      }}
    >
      {children}
    </PrivyProvider>
  );
}
