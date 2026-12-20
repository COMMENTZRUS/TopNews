import { getApiBase } from "./apiBase";

/**
 * Returns an absolute HTTP(S) Solana JSON-RPC endpoint safe for browser requests.
 * Defaults to TopNews-API's server-side proxy (`/api/topnews/wallets/solana-rpc`)
 * so browser Origin headers never trigger HTTP 403 from public Solana RPCs.
 */
export function getSolanaRpcEndpoint(): string {
  const custom = (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
  if (custom) return custom;
  const apiBase = getApiBase().replace(/\/+$/, "");
  const path = `${apiBase}/wallets/solana-rpc`;
  if (/^https?:\/\//i.test(path)) return path;
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${path.startsWith("/") ? "" : "/"}${path}`;
  }
  return `https://topnews.network${path.startsWith("/") ? "" : "/"}${path}`;
}

export function getSolanaConnectionConfig(token?: string | null): {
  commitment: "confirmed";
  httpHeaders?: Record<string, string>;
} {
  const cleanToken = (token || "").trim();
  return cleanToken
    ? { commitment: "confirmed", httpHeaders: { Authorization: `Bearer ${cleanToken}` } }
    : { commitment: "confirmed" };
}

/**
 * Confirms a Solana transaction signature using pure HTTP `getSignatureStatuses` polling
 * (works reliably through HTTP RPC proxies without needing a WebSocket endpoint).
 */
export async function confirmSolanaSignatureHttp(
  connection: {
    getSignatureStatuses: (
      signatures: string[],
      config?: { searchTransactionHistory: boolean },
    ) => Promise<{
      value: Array<{
        err: unknown;
        confirmationStatus?: "processed" | "confirmed" | "finalized" | null;
      } | null>;
    }>;
  },
  signature: string,
  target: "confirmed" | "finalized" = "confirmed",
  timeoutMs = 90_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = res?.value?.[0];
      if (status) {
        if (status.err) {
          const rawErr = JSON.stringify(status.err);
          if (rawErr.includes('"Custom":1')) {
            throw new Error(
              "Insufficient USDC balance in your Solana wallet for this donation amount.",
            );
          }
          throw new Error(`Solana transaction failed on-chain: ${rawErr}`);
        }
        if (
          status.confirmationStatus === "finalized" ||
          (target === "confirmed" && status.confirmationStatus === "confirmed")
        ) {
          return;
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith("Solana transaction failed on-chain:") ||
          err.message.startsWith("Insufficient USDC balance"))
      ) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(
    `Timed out waiting for Solana confirmation. Signature: ${signature} — you can paste it into "Verify Tx" below.`,
  );
}

export interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isConnected?: boolean;
  publicKey?: { toBase58(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<boolean | { publicKey?: { toBase58(): string } }>;
  signTransaction?: (
    tx: import("@solana/web3.js").Transaction,
  ) => Promise<import("@solana/web3.js").Transaction>;
  signAndSendTransaction?: (
    tx: import("@solana/web3.js").Transaction,
  ) => Promise<{ signature: string } | string>;
}

/**
 * Finds an installed browser Solana wallet provider directly (Phantom, Solflare, Backpack, etc.)
 * without routing through Privy's external connector modal (which redirects to the Chrome Web Store
 * if its lazy Wallet Standard session missed the initial page load).
 */
export function getInjectedSolanaProvider(): {
  provider: InjectedSolanaProvider;
  label: string;
} | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } & InjectedSolanaProvider;
    solana?: InjectedSolanaProvider & { providers?: InjectedSolanaProvider[] };
  };

  if (win.phantom?.solana) {
    return { provider: win.phantom.solana, label: "Phantom" };
  }
  if (win.solana?.isPhantom) {
    return { provider: win.solana, label: "Phantom" };
  }
  const multiPhantom = win.solana?.providers?.find((p) => p?.isPhantom);
  if (multiPhantom) {
    return { provider: multiPhantom, label: "Phantom" };
  }
  if (win.solflare) {
    return { provider: win.solflare, label: "Solflare" };
  }
  if (win.backpack?.solana) {
    return { provider: win.backpack.solana, label: "Backpack" };
  }
  if (win.solana) {
    return { provider: win.solana, label: "Solana Wallet" };
  }
  return null;
}

export async function connectInjectedSolanaProvider(
  provider: InjectedSolanaProvider,
  onlyIfTrusted = false,
): Promise<string | null> {
  const res = await provider.connect(onlyIfTrusted ? { onlyIfTrusted: true } : undefined);
  const fromRes =
    typeof res === "object" && res !== null && "publicKey" in res
      ? res.publicKey?.toBase58()
      : undefined;
  return fromRes ?? provider.publicKey?.toBase58() ?? null;
}
