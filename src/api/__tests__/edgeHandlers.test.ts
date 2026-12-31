// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain ESM Vercel edge/node handlers without .d.ts
import edgeFeedHandler from "../../../api/edge-feed.js";
// @ts-expect-error plain ESM Vercel edge/node handlers without .d.ts
import edgePoolHandler from "../../../api/edge-pool.js";
// @ts-expect-error plain ESM Vercel edge/node handlers without .d.ts
import ogItemHandler from "../../../api/og-item.js";

function makeMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body = "";
  const res = {
    setHeader(key: string, value: string) {
      headers.set(key.toLowerCase(), String(value));
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    send(payload: string) {
      body = String(payload ?? "");
      return res;
    },
    end() {
      return res;
    },
    getStatus: () => statusCode,
    getBody: () => body,
    getHeader: (key: string) => headers.get(key.toLowerCase()),
  };
  return res;
}

describe("Vercel Edge & OG handlers runtime tests (H-17, M-20, L-12)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe("api/edge-feed.js", () => {
    it("blocks non-GET/HEAD methods, rejects invalid categories, and denies gated a-rich-mans-news", async () => {
      const postRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=Crypto", { method: "POST" }),
      );
      expect(postRes.status).toBe(405);
      expect(postRes.headers.get("cache-control")).toBe("no-store");

      const gatedRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=a-rich-mans-news"),
      );
      expect(gatedRes.status).toBe(403);
      expect(gatedRes.headers.get("cache-control")).toBe("private, no-store");

      const badCatRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=../etc/passwd"),
      );
      expect(badCatRes.status).toBe(400);
    });

    it("caches complete public feeds and sets no-store when x-feed-counts-complete=0", async () => {
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify([{ _id: "1", title: "BTC" }]), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Feed-Counts-Complete": "1",
          },
        }),
      ) as typeof fetch;

      const okRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?mode=main&cat=Crypto&page=0&limit=60"),
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toContain("s-maxage=5");
      expect(okRes.headers.get("x-feed-counts-complete")).toBe("1");

      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify([{ _id: "1", title: "BTC" }]), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Feed-Counts-Complete": "0",
          },
        }),
      ) as typeof fetch;

      const partialRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?mode=main&cat=Crypto"),
      );
      expect(partialRes.status).toBe(200);
      expect(partialRes.headers.get("cache-control")).toBe("no-store");
      expect(partialRes.headers.get("x-feed-counts-complete")).toBe("0");
    });

    it("M-33: caps cat length at 64, maps 3xx to 502, and rejects non-JSON or malformed JSON bodies", async () => {
      const longCat = "a".repeat(65);
      const longRes = await edgeFeedHandler(
        new Request(`https://topnews.network/api/edge-feed?cat=${longCat}`),
      );
      expect(longRes.status).toBe(400);

      globalThis.fetch = vi.fn(async () =>
        new Response(null, { status: 302, headers: { Location: "https://evil.example" } }),
      ) as typeof fetch;
      const redirRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=Crypto"),
      );
      expect(redirRes.status).toBe(502);
      expect(redirRes.headers.get("cache-control")).toBe("no-store");

      globalThis.fetch = vi.fn(async () =>
        new Response("<html>502 Bad Gateway</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
      ) as typeof fetch;
      const htmlRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=Crypto"),
      );
      expect(htmlRes.status).toBe(502);
      expect(htmlRes.headers.get("cache-control")).toBe("no-store");

      globalThis.fetch = vi.fn(async () =>
        new Response("{not-json", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ) as typeof fetch;
      const badJsonRes = await edgeFeedHandler(
        new Request("https://topnews.network/api/edge-feed?cat=Crypto"),
      );
      expect(badJsonRes.status).toBe(502);
      expect(badJsonRes.headers.get("cache-control")).toBe("no-store");
    });
  });

  describe("api/edge-pool.js (H-17)", () => {
    const sampleL1Pool = {
      pool: {
        id: "l1-pool-1",
        label: "Books",
        dailyDistributionBps: 100,
        topN: 30,
        solanaBalanceMicroUsdc: "100000000",
        ethBalanceMicroUsdc: "0",
        totalDonatedMicroUsdc: "100000000",
        totalDistributedMicroUsdc: "0",
        solanaUsdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        ethUsdcAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      },
      epochDate: "2026-12-29",
      leaderboard: [],
      recentDonations: [],
      recentDistributions: [],
    };

    const sampleLegacyPool = {
      pool: {
        id: "leg-pool-1",
        categoryKey: "good-books",
        pathPrefix: "/denizen/good-books",
        solanaBalanceMicroUsdc: "50000000",
        ethBalanceMicroUsdc: "0",
        totalDonatedMicroUsdc: "50000000",
        totalDistributedMicroUsdc: "0",
      },
      epochDate: "2026-12-29",
      leaderboard: [],
      recentDonations: [],
    };

    it("caches merged unified=1 response only when BOTH L1 and legacy upstreams succeed", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("commentprotocol.com")) {
          return new Response(JSON.stringify(sampleL1Pool), { status: 200 });
        }
        return new Response(JSON.stringify(sampleLegacyPool), { status: 200 });
      }) as typeof fetch;

      const res = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=good-books&unified=1&label=Books"),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("s-maxage=60");
      expect(res.headers.get("x-pool-partial")).toBeNull();
      const body = (await res.json()) as {
        dataSource: string;
        data: { pool: { totalBalanceMicroUsdc: string; pathPrefix: string } };
      };
      expect(body.dataSource).toBe("l1");
      expect(body.data.pool.totalBalanceMicroUsdc).toBe("150000000");
      expect(body.data.pool.pathPrefix).toBe("/denizen/good-books");
    });

    it("returns Cache-Control: no-store + X-Pool-Partial: 1 and accurate /denizen/* & /degen/* pathPrefix when one upstream fails", async () => {
      // Legacy fails while L1 succeeds for a /denizen/* board
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("commentprotocol.com")) {
          return new Response(JSON.stringify(sampleL1Pool), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "down" }), { status: 503 });
      }) as typeof fetch;

      const denizenRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=good-books&unified=1"),
      );
      expect(denizenRes.status).toBe(200);
      expect(denizenRes.headers.get("cache-control")).toBe("no-store");
      expect(denizenRes.headers.get("x-pool-partial")).toBe("1");
      const denizenJson = (await denizenRes.json()) as { data: { pool: { pathPrefix: string } } };
      expect(denizenJson.data.pool.pathPrefix).toBe("/denizen/good-books");

      // Legacy fails while L1 succeeds for a /degen/* board
      const degenRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=dark-ai&unified=1"),
      );
      expect(degenRes.status).toBe(200);
      expect(degenRes.headers.get("cache-control")).toBe("no-store");
      expect(degenRes.headers.get("x-pool-partial")).toBe("1");
      const degenJson = (await degenRes.json()) as { data: { pool: { pathPrefix: string } } };
      expect(degenJson.data.pool.pathPrefix).toBe("/degen/dark-ai");

      // L1 fails while legacy succeeds
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("commentprotocol.com")) {
          return new Response("502", { status: 502 });
        }
        return new Response(JSON.stringify(sampleLegacyPool), { status: 200 });
      }) as typeof fetch;

      const legacyOnlyRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=good-books&unified=1"),
      );
      expect(legacyOnlyRes.status).toBe(200);
      expect(legacyOnlyRes.headers.get("cache-control")).toBe("no-store");
      expect(legacyOnlyRes.headers.get("x-pool-partial")).toBe("1");
      const legacyOnlyJson = (await legacyOnlyRes.json()) as { dataSource: string };
      expect(legacyOnlyJson.dataSource).toBe("legacy");
    });

    it("denies gated a-rich-mans-news board with 403 private, no-store", async () => {
      const res = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=a-rich-mans-news&unified=1"),
      );
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    });

    it("M-16 + M-33: preserves legacy splitter vault fallbacks, caps cat length, maps 3xx to 502, validates JSON, and honors private/no-store", async () => {
      const longCatRes = await edgePoolHandler(
        new Request(`https://topnews.network/api/edge-pool?cat=${"b".repeat(65)}`),
      );
      expect(longCatRes.status).toBe(400);

      // M-16: unified merge falls back to legP splitter PDA / vault ATA
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("commentprotocol.com")) {
          return new Response(JSON.stringify(sampleL1Pool), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            ...sampleLegacyPool,
            pool: {
              ...sampleLegacyPool.pool,
              solanaSplitterPda: "LegacyPda1111111111111111111111111111111111",
              solanaVaultAta: "LegacyVaultAta11111111111111111111111111111",
              solanaSplitterVaultAta: "LegacySplitterVault111111111111111111111111",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const unifiedRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=good-books&unified=1&label=Books"),
      );
      expect(unifiedRes.status).toBe(200);
      const unifiedBody = (await unifiedRes.json()) as {
        data: {
          pool: {
            solanaSplitterPda: string | null;
            solanaVaultAta: string | null;
            solanaSplitterVaultAta: string | null;
          };
        };
      };
      expect(unifiedBody.data.pool.solanaSplitterPda).toBe(
        "LegacyPda1111111111111111111111111111111111",
      );
      expect(unifiedBody.data.pool.solanaVaultAta).toBe(
        "LegacyVaultAta11111111111111111111111111111",
      );
      expect(unifiedBody.data.pool.solanaSplitterVaultAta).toBe(
        "LegacySplitterVault111111111111111111111111",
      );

      // M-33 non-unified: 3xx -> 502
      globalThis.fetch = vi.fn(async () => new Response(null, { status: 301 })) as typeof fetch;
      const redirRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=Crypto"),
      );
      expect(redirRes.status).toBe(502);

      // M-33 non-unified: non-JSON -> 502
      globalThis.fetch = vi.fn(async () =>
        new Response("<html>error</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
      ) as typeof fetch;
      const htmlRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=Crypto"),
      );
      expect(htmlRes.status).toBe(502);

      // M-33 non-unified: honors upstream Cache-Control: private, no-store
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify(sampleLegacyPool), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "private, no-store",
          },
        }),
      ) as typeof fetch;
      const privateRes = await edgePoolHandler(
        new Request("https://topnews.network/api/edge-pool?cat=Crypto"),
      );
      expect(privateRes.status).toBe(200);
      expect(privateRes.headers.get("cache-control")).toBe("private, no-store");
      expect(privateRes.headers.get("cdn-cache-control")).toBe("no-store");
    });
  });

  describe("api/og-item.js (M-20, L-12)", () => {
    it("escapes HTML metadata for public stories and refuses to fetch or cache a-rich-mans-news", async () => {
      const fetchMock = vi.fn(async () =>
        new Response(
          JSON.stringify({
            title: 'Test <script>alert("xss")</script> Headline',
            category: "Crypto",
            points: 42,
            author: "alice",
            text: "Hello & welcome",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const res = makeMockRes();
      await ogItemHandler(
        { method: "GET", query: { id: "story_123", path: "crypto" } },
        res,
      );
      expect(res.getStatus()).toBe(200);
      expect(res.getHeader("cache-control")).toContain("s-maxage=300");
      expect(res.getHeader("content-security-policy")).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.getBody()).not.toContain("<script>");
      expect(res.getBody()).toContain("&lt;script&gt;");
      expect(res.getBody()).toContain("https://topnews.network/crypto/item/story_123");

      // Gated board must NOT fetch upstream and must return private, no-store
      fetchMock.mockClear();
      const gatedRes = makeMockRes();
      await ogItemHandler(
        { method: "GET", query: { id: "secret_1", path: "a-rich-mans-news" } },
        gatedRes,
      );
      expect(gatedRes.getStatus()).toBe(200);
      expect(gatedRes.getHeader("cache-control")).toBe("private, no-store");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
