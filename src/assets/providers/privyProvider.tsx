import { Component, type ErrorInfo, type ReactNode } from "react";
import {
  PrivyProvider,
  type PrivyClientConfig,
} from "@privy-io/react-auth";
import { getResolvedPrivyAppId } from "../../lib/privyAppId";

const privyClientConfig: PrivyClientConfig = {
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
};

type PrivyMountBoundaryProps = {
  appId: string;
  children: ReactNode;
};

type PrivyMountBoundaryState = { hasError: boolean };

/**
 * If Privy rejects the app ID at runtime (wrong env, revoked app, etc.),
 * render children without Privy so the home menu and read-only browsing still work.
 */
class PrivyMountBoundary extends Component<
  PrivyMountBoundaryProps,
  PrivyMountBoundaryState
> {
  state: PrivyMountBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PrivyMountBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.error("[privy] PrivyProvider failed to initialize:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return <>{this.props.children}</>;
    }
    return (
      <PrivyProvider appId={this.props.appId} config={privyClientConfig}>
        {this.props.children}
      </PrivyProvider>
    );
  }
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const privyAppId = getResolvedPrivyAppId();

  if (!privyAppId) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn(
        "[privy] Set VITE_PRIVY_APP_ID or NEXT_PUBLIC_PRIVY_APP_ID (Privy dashboard App ID), or set VITE_DISABLE_PRIVY=1 to skip auth. Auth UI is off until then.",
      );
    }
    return <>{children}</>;
  }

  return (
    <PrivyMountBoundary appId={privyAppId}>{children}</PrivyMountBoundary>
  );
}
