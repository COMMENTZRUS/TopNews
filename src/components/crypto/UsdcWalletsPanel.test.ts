// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUserLike, WalletLike } from "../../assets/providers/authBridge";

const mockGetAccessToken = vi.fn(async () => "tok-wallets-1");
const mockLogin = vi.fn();
const mockLinkWallet = vi.fn();
let mockUser: AuthUserLike | null = {
  id: "did:privy:u1",
  linkedAccounts: [],
};
let mockWallets: WalletLike[] = [];

vi.mock("../../assets/providers/authBridge", () => ({
  usePrivy: () => ({
    authenticated: true,
    user: mockUser,
    login: mockLogin,
    linkWallet: mockLinkWallet,
    getAccessToken: mockGetAccessToken,
  }),
  useViewerSession: () => ({ username: "alice" }),
  useWallets: () => ({ wallets: mockWallets }),
}));

import { UsdcWalletsPanel } from "./UsdcWalletsPanel";

async function flushTicks(count = 6) {
  for (let i = 0; i < count; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("UsdcWalletsPanel & boot-ftdp SPA regressions (H-17, H-19, M-18, M-19, M-20, L-7, L-8)", () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    mockUser = { id: "did:privy:u1", linkedAccounts: [] };
    mockWallets = [];
    vi.clearAllMocks();
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("M-19, M-20, H-17, L-7: L1 ETH min=$10 vs SOL min=$1, mirrors tipDestination to TopNews-API, prevents double-withdraw race, formats exact L1 Max", async () => {
    const fetchLog: Array<{ url: string; method: string; body?: unknown }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      fetchLog.push({ url, method, body });

      if (url.includes("/api/wallets/me/tip-destination")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/wallets/me/tip-destination")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/wallets/me/withdraw")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/wallets/me")) {
        return new Response(
          JSON.stringify({
            username: "alice",
            walletAddress: null,
            ethWalletAddress: null,
            preferredPayoutChain: "solana",
            commentEarningsMicroUsdc: "12345678", // $12.345678
            reputationMicroUsdc: "0",
            tipJarMicroUsdc: "0",
            tipDestination: "reputation",
            prizePools: { accruedMicroUsdc: "0", claimedMicroUsdc: "0", pools: [] },
            config: {
              solanaTreasury: "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB",
              ethereumTreasury: "0x1111111111111111111111111111111111111111",
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            ledger: [],
            withdrawals: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/wallets/me")) {
        return new Response(
          JSON.stringify({
            username: "alice",
            karma: 5,
            commentEarningsUsdc: 0,
            reputationUsdc: 0,
            tipJarUsdc: 0,
            accruedPrizePoolMicroUsdc: "0",
            tipDestination: "reputation",
            config: {
              solanaTreasury: null,
              ethereumTreasury: null,
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
              cardEnabled: false,
              cardOnrampUrl: null,
            },
            ledger: [],
            withdrawals: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(MemoryRouter, null, React.createElement(UsdcWalletsPanel)),
      );
    });
    await flushTicks();

    // M-20: Switching tip destination in L1 mode mirrors PUT to BOTH cpMoneyFetch & apiFetch
    const commentEarningsRadio = Array.from(container.querySelectorAll("input[type='radio']"))[0] as HTMLInputElement;
    expect(commentEarningsRadio).toBeTruthy();
    await act(async () => {
      commentEarningsRadio.click();
    });
    await flushTicks();
    const putDestCalls = fetchLog.filter((c) => c.method === "PUT" && c.url.includes("tip-destination"));
    expect(putDestCalls).toHaveLength(2);
    expect(putDestCalls.some((c) => c.url.includes("/api/wallets/me/tip-destination"))).toBe(true);
    expect(putDestCalls.some((c) => !c.url.includes("/api/wallets/me/tip-destination") && c.url.includes("/wallets/me/tip-destination"))).toBe(true);

    // Open Withdraw panel
    const withdrawToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Withdraw USDC"),
    );
    expect(withdrawToggle).toBeTruthy();
    await act(async () => {
      withdrawToggle!.click();
    });

    // M-19: Default Solana min is $1.00; switching to Ethereum switches min to $10.00!
    expect(container.textContent).toContain("Minimum withdrawal: $1.00 USDC");
    const chainSelect = container.querySelector("select") as HTMLSelectElement;
    expect(chainSelect).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setter?.call(chainSelect, "ethereum");
      chainSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("Minimum withdrawal: $10.00 USDC");

    // L-7: Clicking Max in L1 mode populates exact micro-USDC "12.345678"
    const maxBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Max");
    expect(maxBtn).toBeTruthy();
    await act(async () => {
      maxBtn!.click();
    });
    const numInput = container.querySelector("input[type='number']") as HTMLInputElement;
    expect(numInput.value).toBe("12.345678");

    // Switch back to Solana (to exercise async dynamic import in validateWithdrawDestination)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setter?.call(chainSelect, "solana");
      chainSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addrInput = container.querySelector("input[type='text']") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(addrInput, "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB");
      addrInput.dispatchEvent(new Event("input", { bubbles: true }));
      addrInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // H-17: Rapid double-click on "Request USDC Withdrawal" only sends ONE POST!
    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Request USDC Withdrawal"),
    );
    expect(submitBtn).toBeTruthy();
    await act(async () => {
      submitBtn!.click();
      submitBtn!.click();
    });
    await flushTicks(10);
    const withdrawPosts = fetchLog.filter((c) => c.method === "POST" && c.url.includes("/api/wallets/me/withdraw"));
    expect(withdrawPosts).toHaveLength(1);
  });

  it("M-18: respects pendingSync on Card 1 in legacy fallback mode, avoids contradicting Legacy Banner, and prompts to link SOL wallet for on-chain-only rewards", async () => {
    const collectCalls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/pools/collect")) {
        collectCalls.push(url);
        return new Response(JSON.stringify({ message: "400" }), { status: 400 });
      }
      // L1 returns non-JSON 200 -> L-8 guards .json() and falls back to legacy!
      if (url.includes("/api/wallets/me")) {
        return new Response("<html>gateway error</html>", { status: 200 });
      }
      if (url.includes("/wallets/me")) {
        return new Response(
          JSON.stringify({
            username: "alice",
            karma: 10,
            commentEarningsUsdc: 0,
            reputationUsdc: 0,
            tipJarUsdc: 0,
            accruedPrizePoolMicroUsdc: "2500000", // $2.50 total
            accruedPrizePoolByRail: {
              offChainCollectibleMicroUsdc: "0",
              onChainClaimableMicroUsdc: "0",
              pendingSyncMicroUsdc: "2500000", // 100% pending_sync!
            },
            tipDestination: "comment_earnings",
            config: {
              solanaTreasury: null,
              ethereumTreasury: null,
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
              cardEnabled: false,
              cardOnrampUrl: null,
            },
            ledger: [],
            withdrawals: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(MemoryRouter, null, React.createElement(UsdcWalletsPanel)),
      );
    });
    await flushTicks();

    // Must NOT render "Collect Rewards" button when 100% pending_sync!
    expect(container.textContent).toContain("queued for automatic on-chain Solana splitter drip");
    expect(
      Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Collect Rewards"),
      ),
    ).toBeUndefined();

    // Now test on-chain-only claimable with 0 linked SOL wallets -> prompts Link Solana Wallet and NEVER calls /pools/collect
    await act(async () => {
      root?.unmount();
    });
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/pools/collect")) {
        collectCalls.push(url);
        return new Response(JSON.stringify({ message: "400" }), { status: 400 });
      }
      if (url.includes("/api/wallets/me")) {
        return new Response(JSON.stringify({ error: "offline" }), { status: 503 });
      }
      if (url.includes("/wallets/me")) {
        return new Response(
          JSON.stringify({
            username: "alice",
            karma: 10,
            commentEarningsUsdc: 0,
            reputationUsdc: 0,
            tipJarUsdc: 0,
            accruedPrizePoolMicroUsdc: "3000000",
            accruedPrizePoolByRail: {
              offChainCollectibleMicroUsdc: "0",
              onChainClaimableMicroUsdc: "3000000",
              pendingSyncMicroUsdc: "0",
            },
            tipDestination: "comment_earnings",
            config: {
              solanaTreasury: null,
              ethereumTreasury: null,
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
              cardEnabled: false,
              cardOnrampUrl: null,
            },
            ledger: [],
            withdrawals: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(MemoryRouter, null, React.createElement(UsdcWalletsPanel)),
      );
    });
    await flushTicks();

    const linkBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Link Solana Wallet to Claim"),
    );
    expect(linkBtn).toBeTruthy();
    await act(async () => {
      linkBtn!.click();
    });
    await flushTicks();
    expect(mockLinkWallet).toHaveBeenCalledWith("solana-only");
    expect(collectCalls).toHaveLength(0);
  });

  it("H-19: boot-ftdp.js disables FTDP consent on SPA pushState/popstate into sensitive routes and suppresses exit flush", () => {
    const events: string[] = [];
    let currentConsent = "0";
    const origPush = window.history.pushState.bind(window.history);
    const origReplace = window.history.replaceState.bind(window.history);

    try {
      window.history.replaceState({}, "", "/crypto");
      (window as unknown as { FTDP?: unknown }).FTDP = {
        init: vi.fn((cfg: { consentFlags: string }) => {
          currentConsent = cfg.consentFlags;
          events.push(`init:${currentConsent}`);
          // Simulate ftdp-snippet-v1.5.1.js patching history.pushState inside init()
          const prevPush = window.history.pushState;
          window.history.pushState = function (...args: Parameters<History["pushState"]>) {
            const ret = prevPush.apply(this, args);
            events.push(`ftdp-spa:${window.location.pathname}:consent=${currentConsent}`);
            return ret;
          };
        }),
        setConsent: vi.fn((flag: string) => {
          currentConsent = flag;
          events.push(`setConsent:${flag}`);
        }),
      };

      const bootCode = readFileSync(resolve(process.cwd(), "public/boot-ftdp.js"), "utf8");
      // eslint-disable-next-line no-eval
      (0, eval)(bootCode);

      expect(events[0]).toBe("init:11");

      // Navigate into every sensitive route via SPA pushState -> FTDP must see consent=0!
      for (const path of [
        "/a-rich-mans-news/item/123",
        "/messages/alice",
        "/notifications",
        "/profile",
        "/admin",
        "/humanity",
      ]) {
        events.length = 0;
        window.history.pushState({}, "", path);
        expect(events).toContain(`ftdp-spa:${path}:consent=0`);
        expect(currentConsent).toBe("0");
      }

      // Leaving sensitive route back to /crypto must keep consent=0 during FTDP route-exit flush,
      // then restore consent=11 AFTER the transition completes!
      events.length = 0;
      window.history.pushState({}, "", "/crypto");
      expect(events).toContain("ftdp-spa:/crypto:consent=0");
      expect(currentConsent).toBe("11");
    } finally {
      window.history.pushState = origPush;
      window.history.replaceState = origReplace;
      delete (window as unknown as { FTDP?: unknown }).FTDP;
      delete (window as unknown as { __tnSyncFtdpConsent?: unknown }).__tnSyncFtdpConsent;
    }
  });
});
