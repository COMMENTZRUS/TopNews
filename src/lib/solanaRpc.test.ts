import { afterEach, describe, expect, it, vi } from "vitest";
import { getSolanaRpcEndpoint, redactRpcUrlQuery } from "./solanaRpc";

describe("solanaRpc browser key hygiene", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("defaults browser RPC requests to the server-side /wallets/solana-rpc proxy", () => {
    vi.stubEnv("VITE_SOLANA_RPC_URL", "");
    const endpoint = getSolanaRpcEndpoint();
    expect(endpoint).toMatch(/\/wallets\/solana-rpc$/);
    expect(endpoint).not.toContain("api-key=");
  });

  it("warns if VITE_SOLANA_RPC_URL accidentally embeds an API key query param", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("VITE_SOLANA_RPC_URL", "https://mainnet.helius-rpc.com/?api-key=leaked-key");
    const endpoint = getSolanaRpcEndpoint();
    expect(endpoint).toBe("https://mainnet.helius-rpc.com/?api-key=leaked-key");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain("SOLANA_RPC_URL");
  });

  it("redacts ?api-key=... query parameters from RPC error strings", () => {
    expect(
      redactRpcUrlQuery("RPC error at https://mainnet.helius-rpc.com/?api-key=secret123"),
    ).toBe("RPC error at https://mainnet.helius-rpc.com/?[redacted]");
  });
});
