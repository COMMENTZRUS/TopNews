import { getApiBase } from "./apiBase";

const RPC_SECRET_QUERY_RE = /[?&](?:api[-_]?key|apikey|token|secret)=/i;

export function redactRpcUrlQuery(input: string): string {
  return input
    .replace(/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>)]*/gi, "$1?[redacted]")
    .replace(/([?&](?:api[-_]?key|apikey|token|secret)=)[^&\s"'<>)]+/gi, "$1[redacted]");
}

/**
 * Returns an absolute HTTP(S) Solana JSON-RPC endpoint safe for browser requests.
 * Defaults to TopNews-API's server-side proxy (`/api/topnews/wallets/solana-rpc`)
 * so browser Origin headers never trigger HTTP 403 and paid Helius/QuickNode API keys
 * stay strictly server-side on `TopNews-API`'s `SOLANA_RPC_URL` (never in `VITE_*`).
 */
export function getSolanaRpcEndpoint(): string {
  const custom = (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
  if (custom) {
    if (RPC_SECRET_QUERY_RE.test(custom) && typeof console !== "undefined") {
      console.warn(
        "[solanaRpc] VITE_SOLANA_RPC_URL appears to contain an API key query parameter. " +
          "Move paid Helius/RPC credentials to TopNews-API SOLANA_RPC_URL so browser requests proxy via /wallets/solana-rpc.",
      );
    }
    return custom;
  }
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
    getSignatureStatuses: (signatures: string[]) => Promise<{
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
      // Do NOT pass `{ searchTransactionHistory: true }`: TopNews-API's hardened
      // Solana RPC proxy explicitly forbids archival history lookups.
      const res = await connection.getSignatureStatuses([signature]);
      const status = res?.value?.[0];
      if (status) {
        if (status.err) {
          const rawErr = JSON.stringify(status.err);
          if (rawErr.includes('"Custom":1')) {
            throw new Error(
              "Insufficient USDC balance in your Solana wallet for this donation amount.",
            );
          }
          throw new Error(`Solana transaction failed on-chain: ${redactRpcUrlQuery(rawErr)}`);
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
  signMessage?: (
    message: Uint8Array,
    display?: string,
  ) => Promise<{ signature: Uint8Array } | Uint8Array>;
}

function inferSolanaProviderLabel(provider: InjectedSolanaProvider, fallback = "Solana Wallet"): string {
  if (provider.isPhantom) return "Phantom";
  if (provider.isSolflare) return "Solflare";
  if (provider.isBackpack) return "Backpack";
  return fallback;
}

export function getAllInjectedSolanaProviders(): Array<{
  provider: InjectedSolanaProvider;
  label: string;
}> {
  if (typeof window === "undefined") return [];
  const win = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider } & InjectedSolanaProvider;
    solana?: InjectedSolanaProvider & { providers?: InjectedSolanaProvider[] };
  };

  const candidates: Array<{ provider: InjectedSolanaProvider; label: string }> = [];
  const seen = new Set<InjectedSolanaProvider>();
  const add = (provider: InjectedSolanaProvider | undefined | null, fallbackLabel: string) => {
    if (!provider || typeof provider !== "object" || seen.has(provider)) return;
    seen.add(provider);
    candidates.push({
      provider,
      label: inferSolanaProviderLabel(provider, fallbackLabel),
    });
  };

  add(win.phantom?.solana, "Phantom");
  add(win.solflare, "Solflare");
  add(win.backpack?.solana, "Backpack");
  if (win.backpack && typeof win.backpack.connect === "function") {
    add(win.backpack, "Backpack");
  }
  if (Array.isArray(win.solana?.providers)) {
    for (const p of win.solana.providers) {
      add(p, "Solana Wallet");
    }
  }
  add(win.solana, "Solana Wallet");

  return candidates;
}

/**
 * Finds an installed browser Solana wallet provider directly (Phantom, Solflare, Backpack, etc.)
 * without routing through Privy's external connector modal.
 * When `expectedAddress` is provided, scans all installed providers and prefers the one whose
 * active `publicKey` matches `expectedAddress` (or whose client name matches `preferredClientType`).
 */
export function getInjectedSolanaProvider(
  expectedAddress?: string | null,
  preferredClientType?: string | null,
): {
  provider: InjectedSolanaProvider;
  label: string;
} | null {
  const candidates = getAllInjectedSolanaProviders();
  if (candidates.length === 0) return null;

  const targetAddr = (expectedAddress || "").trim();
  if (targetAddr) {
    const exactMatch = candidates.find(
      ({ provider }) => provider.publicKey?.toBase58?.() === targetAddr,
    );
    if (exactMatch) return exactMatch;
  }

  const clientHint = (preferredClientType || "").trim().toLowerCase();
  if (clientHint) {
    const hintMatch = candidates.find(({ label, provider }) => {
      const l = label.toLowerCase();
      if (clientHint.includes("phantom") && (l === "phantom" || provider.isPhantom)) return true;
      if (clientHint.includes("solflare") && (l === "solflare" || provider.isSolflare)) return true;
      if (clientHint.includes("backpack") && (l === "backpack" || provider.isBackpack)) return true;
      return l === clientHint;
    });
    if (hintMatch) return hintMatch;
  }

  const connected = candidates.find(
    ({ provider }) => Boolean(provider.publicKey?.toBase58?.()),
  );
  return connected ?? candidates[0];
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
