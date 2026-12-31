import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPrizePoolBar, fetchBoardPrizePoolData } from "./BoardPrizePoolBar";

const mockGetAccessToken = vi.fn(async () => "tok-1");
const mockLinkWallet = vi.fn();
const mockWallets: never[] = [];

vi.mock("../../assets/providers/authBridge", () => ({
  usePrivy: () => ({
    authenticated: true,
    getAccessToken: mockGetAccessToken,
    linkWallet: mockLinkWallet,
  }),
  useWallets: () => ({ wallets: mockWallets }),
}));

describe("BoardPrizePoolBar (M-8 tally proofs, M-10 combined Est. Daily, L-6 fail-closed)", () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("recalculates row Est. Daily from combined L1+legacy dailyPayout and renders Recent Payouts & Tally Proofs", async () => {
    const validSig = "4".repeat(88);
    const validTallySig = "6".repeat(88);
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/pools/board/")) {
        return new Response(
          JSON.stringify({
            pool: {
              id: "pool-1",
              topicType: "board",
              topicKey: "topnews:crypto",
              label: "Crypto",
              dailyDistributionBps: 100, // 1%
              topN: 10,
              solanaBalanceMicroUsdc: "1000000000", // $1,000 L1
              ethBalanceMicroUsdc: "0",
              totalBalanceMicroUsdc: "1000000000",
              dailyPayoutMicroUsdc: "10000000", // $10/day L1-only -> $1/slot L1-only
              totalDonatedMicroUsdc: "1000000000",
              totalDistributedMicroUsdc: "50000000",
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            epochDate: "2026-12-26",
            leaderboard: [
              {
                rank: 1,
                userId: "u1",
                username: "satoshi",
                score: 42,
                commentCount: 5,
                shareBps: 1000,
                projectedDailyMicroUsdc: "1000000", // stale L1-only $1.00
              },
            ],
            recentDonations: [],
            recentDistributions: [
              {
                id: "dist-1",
                epochDate: "2026-12-25",
                poolBalanceMicroUsdc: "3000000000",
                distributedMicroUsdc: "30000000", // $30.00
                solanaDripMicroUsdc: "30000000",
                ethDripMicroUsdc: "0",
                recipientCount: 10,
                solanaTxSig: validSig,
                tallyTxSignature: validTallySig,
                dailyVoteRoot: "0xdeadbeef1234567890abcdef12345678",
                tallyReceiptCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
                createdAt: "2026-12-25T08:00:00.000Z",
              },
            ],
            me: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      // Legacy pool adds $2,000 -> combined $3,000 -> 1% = $30/day -> 10 slots = $3.00/day per slot!
      return new Response(
        JSON.stringify({
          pool: {
            id: "legacy-1",
            categoryKey: "Crypto",
            label: "Crypto",
            pathPrefix: "/crypto",
            dailyDistributionBps: 100,
            topN: 10,
            poolShareBps: 9650,
            protocolFeeBps: 350,
            solanaBalanceMicroUsdc: "2000000000",
            ethBalanceMicroUsdc: "0",
            totalBalanceMicroUsdc: "2000000000",
            dailyPayoutMicroUsdc: "20000000",
            totalDonatedMicroUsdc: "2000000000",
            totalProtocolFeeMicroUsdc: "0",
            totalDistributedMicroUsdc: "0",
            minActivationMicroUsdc: "1000000",
            solanaReserveAddress: null,
            solanaRevenueAddress: null,
            solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            ethReserveAddress: null,
            ethRevenueAddress: null,
            ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
          },
          epochDate: "2026-12-26",
          leaderboard: [],
          recentDonations: [],
          me: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/crypto?donate=1"] },
          React.createElement(BoardPrizePoolBar, {
            categoryKey: "Crypto",
            boardTitle: "Crypto",
          }),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch to Top 10 Leaderboard tab (rendered in document.body portal)
    const lbBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Top 10 (1)"),
    );
    expect(lbBtn).toBeTruthy();
    await act(async () => {
      lbBtn!.click();
    });

    // Both per-slot header and satoshi's row must reflect combined $3.00/day (NOT stale $1.00!)
    expect(document.body.textContent).toContain("$3.00/day per slot");
    const rowText = document.body.querySelector("tbody tr")?.textContent || "";
    expect(rowText).toContain("satoshi");
    expect(rowText).toContain("$3.00");

    // Expand Recent Payouts & Tally Proofs
    const tallyToggle = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Recent Payouts & Tally Proofs (1)"),
    );
    expect(tallyToggle).toBeTruthy();
    await act(async () => {
      tallyToggle!.click();
    });

    expect(document.body.textContent).toContain("2026-12-25");
    expect(document.body.textContent).toContain("$30.00 USDC");
    const links = Array.from(document.body.querySelectorAll("a")).map((a) => ({
      text: a.textContent,
      href: a.getAttribute("href"),
    }));
    expect(links).toEqual(
      expect.arrayContaining([
        { text: "Payout Tx ↗", href: `https://solscan.io/tx/${validSig}` },
        { text: "Tally Tx ↗", href: `https://solscan.io/tx/${validTallySig}` },
      ]),
    );
  });

  it("fails closed on gated a-rich-mans-news when legacy TopNews-API fails with network error", async () => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/pools/board/")) {
        return new Response(
          JSON.stringify({
            pool: {
              id: "pool-rich",
              topicType: "board",
              topicKey: "topnews:a-rich-mans-news",
              label: "A Rich Man's News",
              dailyDistributionBps: 100,
              topN: 30,
              solanaBalanceMicroUsdc: "5000000000",
              ethBalanceMicroUsdc: "0",
              totalBalanceMicroUsdc: "5000000000",
              dailyPayoutMicroUsdc: "50000000",
              totalDonatedMicroUsdc: "5000000000",
              totalDistributedMicroUsdc: "0",
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            leaderboard: [],
            recentDonations: [],
            me: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      // Network failure on gated legacy endpoint -> legacyRes === null
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/a-rich-mans-news"] },
          React.createElement(BoardPrizePoolBar, {
            categoryKey: "a-rich-mans-news",
            boardTitle: "A Rich Man's News",
          }),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Must fail closed and render null (no trigger button!)
    expect(container.querySelector("button.tn-pool-trigger")).toBeNull();
  });

  it("L-8: survives malformed non-JSON L1 response and falls back to legacy, and scopes myRank fallback to legacy leaderboard", async () => {
    // 1. L1 returns HTTP 200 with HTML body -> .json().catch(() => null) falls back cleanly to legacy!
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/pools/board/")) {
        return new Response("<html>502 Bad Gateway</html>", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          pool: {
            id: "legacy-fallback",
            categoryKey: "Crypto",
            label: "Crypto",
            pathPrefix: "/crypto",
            dailyDistributionBps: 100,
            topN: 30,
            poolShareBps: 9650,
            protocolFeeBps: 350,
            solanaBalanceMicroUsdc: "5000000",
            ethBalanceMicroUsdc: "0",
            totalBalanceMicroUsdc: "5000000",
            dailyPayoutMicroUsdc: "50000",
            totalDonatedMicroUsdc: "5000000",
            totalProtocolFeeMicroUsdc: "0",
            totalDistributedMicroUsdc: "0",
            minActivationMicroUsdc: "1000000",
            solanaReserveAddress: null,
            solanaRevenueAddress: null,
            solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            ethReserveAddress: null,
            ethRevenueAddress: null,
            ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
          },
          epochDate: "2026-12-27",
          leaderboard: [],
          recentDonations: [],
          me: {
            userId: "u-me",
            username: "me",
            poolAccruedMicroUsdc: "0",
            poolCollectedMicroUsdc: "0",
            globalAccruedMicroUsdc: "0",
            myRank: 4,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const fallbackRes = await fetchBoardPrizePoolData({
      categoryKey: "Crypto",
      boardTitle: "Crypto",
      token: "tok-1",
    });
    expect(fallbackRes.status).toBe("ok");
    if (fallbackRes.status === "ok") {
      expect(fallbackRes.dataSource).toBe("legacy");
      expect(fallbackRes.data.pool.id).toBe("legacy-fallback");
    }

    // 2. When L1 leaderboard is non-empty and L1 myRank is null, do NOT bleed legacy myRank=4
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/pools/board/")) {
        return new Response(
          JSON.stringify({
            pool: {
              id: "pool-l1",
              topicType: "board",
              topicKey: "topnews:crypto",
              label: "Crypto",
              dailyDistributionBps: 100,
              topN: 30,
              solanaBalanceMicroUsdc: "10000000",
              ethBalanceMicroUsdc: "0",
              totalBalanceMicroUsdc: "10000000",
              dailyPayoutMicroUsdc: "100000",
              totalDonatedMicroUsdc: "10000000",
              totalDistributedMicroUsdc: "0",
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            epochDate: "2026-12-27",
            leaderboard: [
              {
                rank: 1,
                userId: "other",
                username: "other",
                score: 10,
                commentCount: 2,
                shareBps: 1000,
                projectedDailyMicroUsdc: "100000",
              },
            ],
            recentDonations: [],
            me: {
              userId: "u-me",
              poolAccruedMicroUsdc: "0",
              poolClaimedMicroUsdc: "0",
              globalAccruedMicroUsdc: "0",
              myRank: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          pool: {
            id: "legacy-1",
            categoryKey: "Crypto",
            label: "Crypto",
            pathPrefix: "/crypto",
            dailyDistributionBps: 100,
            topN: 30,
            poolShareBps: 9650,
            protocolFeeBps: 350,
            solanaBalanceMicroUsdc: "0",
            ethBalanceMicroUsdc: "0",
            totalBalanceMicroUsdc: "0",
            dailyPayoutMicroUsdc: "0",
            totalDonatedMicroUsdc: "0",
            totalProtocolFeeMicroUsdc: "0",
            totalDistributedMicroUsdc: "0",
            minActivationMicroUsdc: "1000000",
            solanaReserveAddress: null,
            solanaRevenueAddress: null,
            solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            ethReserveAddress: null,
            ethRevenueAddress: null,
            ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
          },
          epochDate: "2026-12-27",
          leaderboard: [],
          recentDonations: [],
          me: {
            userId: "u-me",
            username: "me",
            poolAccruedMicroUsdc: "0",
            poolCollectedMicroUsdc: "0",
            globalAccruedMicroUsdc: "0",
            myRank: 4,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const l1Res = await fetchBoardPrizePoolData({
      categoryKey: "Crypto",
      boardTitle: "Crypto",
      token: "tok-1",
    });
    expect(l1Res.status).toBe("ok");
    if (l1Res.status === "ok") {
      expect(l1Res.data.me?.myRank).toBeNull();
    }
  });

  it("M-16: falls back to legP vault fields and solanaSplitterVaultAta in fetchBoardPrizePoolData", async () => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/pools/board/")) {
        return new Response(
          JSON.stringify({
            pool: {
              id: "pool-l1",
              topicType: "board",
              topicKey: "topnews:ai",
              label: "AI",
              dailyDistributionBps: 100,
              topN: 30,
              solanaBalanceMicroUsdc: "1000000",
              ethBalanceMicroUsdc: "0",
              totalBalanceMicroUsdc: "1000000",
              dailyPayoutMicroUsdc: "10000",
              totalDonatedMicroUsdc: "1000000",
              totalDistributedMicroUsdc: "0",
              solanaSplitterPda: null,
              solanaSplitterVaultAta: null,
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            leaderboard: [],
            recentDonations: [],
            me: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          pool: {
            id: "legacy-ai",
            categoryKey: "AI",
            label: "AI",
            pathPrefix: "/ai",
            dailyDistributionBps: 100,
            topN: 30,
            poolShareBps: 9650,
            protocolFeeBps: 350,
            solanaBalanceMicroUsdc: "2000000",
            ethBalanceMicroUsdc: "0",
            totalBalanceMicroUsdc: "2000000",
            dailyPayoutMicroUsdc: "20000",
            totalDonatedMicroUsdc: "2000000",
            totalProtocolFeeMicroUsdc: "0",
            totalDistributedMicroUsdc: "0",
            minActivationMicroUsdc: "1000000",
            solanaSplitterPda: "LegacyPda1111111111111111111111111111111111",
            solanaVaultAta: "LegacyVaultAta11111111111111111111111111111",
            solanaReserveAddress: null,
            solanaRevenueAddress: null,
            solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            ethReserveAddress: null,
            ethRevenueAddress: null,
            ethereumUsdcContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
          },
          leaderboard: [],
          recentDonations: [],
          me: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const res = await fetchBoardPrizePoolData({
      categoryKey: "AI",
      boardTitle: "AI",
      token: "tok-1",
    });
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.data.pool.solanaSplitterPda).toBe("LegacyPda1111111111111111111111111111111111");
      expect(res.data.pool.solanaVaultAta).toBe("LegacyVaultAta11111111111111111111111111111");
    }
  });

  it("H-26 & L-4: avoids duplicate loadPool on modal click, prevents cross-board stale overwrite, and shows 26 pools on public boards", async () => {
    let resolveGamingL1!: (res: Response) => void;
    let gamingFetches = 0;
    let podcastsFetches = 0;
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("topnews%3Agaming") || href.includes("topnews:gaming")) {
        gamingFetches += 1;
        return new Promise<Response>((resolve) => {
          resolveGamingL1 = resolve;
        });
      }
      if (href.includes("/pools/Gaming")) {
        return Promise.resolve(
          new Response(JSON.stringify({ pool: null }), { status: 404 }),
        );
      }
      if (href.includes("topnews%3Apodcasts") || href.includes("topnews:podcasts")) {
        podcastsFetches += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              pool: {
                id: "pool-podcasts",
                topicType: "board",
                topicKey: "topnews:podcasts",
                label: "Podcasts",
                dailyDistributionBps: 100,
                topN: 30,
                solanaBalanceMicroUsdc: "9000000", // $9
                ethBalanceMicroUsdc: "0",
                totalBalanceMicroUsdc: "9000000",
                dailyPayoutMicroUsdc: "90000",
                totalDonatedMicroUsdc: "9000000",
                totalDistributedMicroUsdc: "0",
                solanaReserveAddress: "PodcastsReserve1111111111111111111111111111",
                solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
              },
              leaderboard: [],
              recentDonations: [],
              me: {
                userId: "u1",
                poolAccruedMicroUsdc: "0",
                poolClaimedMicroUsdc: "0",
                globalAccruedMicroUsdc: "0",
                myRank: null,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ pool: null }), { status: 404 }));
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/gaming"] },
          React.createElement(BoardPrizePoolBar, {
            categoryKey: "Gaming",
            boardTitle: "Gaming",
          }),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(gamingFetches).toBe(1);

    // Navigate from Gaming -> Podcasts while Gaming's fetch is still pending
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/podcasts"] },
          React.createElement(BoardPrizePoolBar, {
            categoryKey: "Podcasts",
            boardTitle: "Podcasts",
          }),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(podcastsFetches).toBe(1);
    expect(container.textContent).toContain("9");

    // Now resolve the stale Gaming response ($555) — MUST NOT overwrite Podcasts's $9 balance!
    await act(async () => {
      resolveGamingL1(
        new Response(
          JSON.stringify({
            pool: {
              id: "pool-gaming",
              topicType: "board",
              topicKey: "topnews:gaming",
              label: "Gaming",
              dailyDistributionBps: 100,
              topN: 30,
              solanaBalanceMicroUsdc: "555000000", // $555
              ethBalanceMicroUsdc: "0",
              totalBalanceMicroUsdc: "555000000",
              dailyPayoutMicroUsdc: "5550000",
              totalDonatedMicroUsdc: "555000000",
              totalDistributedMicroUsdc: "0",
              solanaReserveAddress: "GamingReserve111111111111111111111111111111",
              solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
              ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
            },
            leaderboard: [],
            recentDonations: [],
            me: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain("555");
    expect(container.textContent).toContain("9");

    // Clicking the pool trigger opens the modal with only ONE personal fetch (not 2!) and shows "all 26 pools"
    const podcastsFetchesBeforeClick = podcastsFetches;
    const triggerBtn = container.querySelector("button.tn-pool-trigger") as HTMLButtonElement;
    expect(triggerBtn).toBeTruthy();
    await act(async () => {
      triggerBtn.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(podcastsFetches - podcastsFetchesBeforeClick).toBe(1);
    expect(document.body.textContent).toContain("all 26 pools");
    expect(document.body.textContent).not.toContain("all 27 pools");
  });
});
