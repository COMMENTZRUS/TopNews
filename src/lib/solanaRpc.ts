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

/**
 * Confirms a Solana transaction signature using pure HTTP `getSignatureStatuses` polling
 * (works reliably through HTTP RPC proxies without needing a WebSocket endpoint).
 */
export async function confirmSolanaSignatureHttp(
  connection: {
    getSignatureStatuses: (
      signatures: string[],
      config?: { searchTransactionHistory?: boolean },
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
          throw new Error(`Solana transaction failed on-chain: ${JSON.stringify(status.err)}`);
        }
        if (
          status.confirmationStatus === "finalized" ||
          (target === "confirmed" && status.confirmationStatus === "confirmed")
        ) {
          return;
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Solana transaction failed on-chain:")) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(
    `Timed out waiting for Solana confirmation. Signature: ${signature} — you can paste it into "Verify Tx" below.`,
  );
}
