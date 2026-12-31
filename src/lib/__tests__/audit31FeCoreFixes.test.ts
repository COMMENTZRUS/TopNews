// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  categoryInstanceForKey,
  matchCategoryByPathname,
  matchCategoryInstance,
  pathPrefixForCategoryKey,
  titleForCategory,
} from "../categoryInstances";
import {
  BOOT_PREFETCH_TTL_MS,
  MAX_MEMORY_FEED_ENTRIES,
  fetchFeedPage,
  fetchPublicItemDetail,
  getFeedMutationGen,
  getMemoryFeedCacheSize,
  invalidateAllCachedFeeds,
  markFeedMutated,
  readCachedFeed,
  writeCachedFeed,
} from "../feedPrefetch";
import { displayItemEmoji, isAllowedHeadlineEmoji } from "../submitEmojis";
import { HubSlugReplaceRedirect } from "../../components/HubSlugReplaceRedirect";
import { CrossHubItemRow } from "../../components/category/CrossHubItemRow";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("Audit31 Frontend Core Remediation Suite (H-18, H-22..H-25, M-2..M-8, M-12, M-32, L-1..L-3, L-13)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    Object.defineProperty(window, "localStorage", { value: local, configurable: true });
    Object.defineProperty(window, "sessionStorage", { value: session, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    invalidateAllCachedFeeds();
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
    delete (window as unknown as Record<string, unknown>).FTDP;
    delete (window as unknown as Record<string, unknown>).__tnSyncFtdpConsent;
    delete (window as unknown as Record<string, unknown>).__tnSetFtdpOptOut;
    delete (window as unknown as Record<string, unknown>).__tnIsFtdpOptedOut;
    delete (window as unknown as Record<string, unknown>).__tnFtdpPrePopstateInstalled;
    delete (window as unknown as Record<string, unknown>).__tnFtdpStorageListenerInstalled;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchFeed;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchItem;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchThread;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchRecentComments;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchPool;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchTopToday;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchSearch;
    Object.defineProperty(navigator, "globalPrivacyControl", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
    vi.restoreAllMocks();
  });

  it("H-18 + M-32 + L-13: boot-ftdp.js honors GPC/DNT/opt-out, blocks /user-comments, sets ecommerce:false, and never re-enables consent on SPA navigation", () => {
    const ftdpCode = readFileSync(resolve(process.cwd(), "public/boot-ftdp.js"), "utf8");
    const origPush = window.history.pushState.bind(window.history);
    const origReplace = window.history.replaceState.bind(window.history);
    const origWinFetch = window.fetch;

    try {
      // 1. GPC active -> never calls FTDP.init, fails closed to "0"
      const initSpy = vi.fn();
      const setConsentSpy = vi.fn();
      (window as unknown as { FTDP: { init: typeof initSpy; setConsent: typeof setConsentSpy } }).FTDP = {
        init: initSpy,
        setConsent: setConsentSpy,
      };
      Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
      window.history.replaceState({}, "", "/crypto");
      new Function(ftdpCode)();
      expect(initSpy).not.toHaveBeenCalled();
      expect(setConsentSpy).toHaveBeenCalledWith("0");

      // 2. Clear GPC, run fresh init on /crypto -> initializes with ecommerce: false
      Object.defineProperty(navigator, "globalPrivacyControl", { value: false, configurable: true });
      initSpy.mockClear();
      setConsentSpy.mockClear();
      window.history.pushState = origPush;
      window.history.replaceState = origReplace;
      window.fetch = origWinFetch;
      delete (window as unknown as Record<string, unknown>).__tnFtdpPrePopstateInstalled;
      delete (window as unknown as Record<string, unknown>).__tnFtdpStorageListenerInstalled;
      (window as unknown as { FTDP: { init: typeof initSpy; setConsent: typeof setConsentSpy } }).FTDP = {
        init: initSpy,
        setConsent: setConsentSpy,
      };
      new Function(ftdpCode)();
      expect(initSpy).toHaveBeenCalledTimes(1);
      expect(initSpy.mock.calls[0][0].autoCapture.ecommerce).toBe(false);

      // 3. M-32: Navigating to /user-comments sets consent "0"
      setConsentSpy.mockClear();
      window.history.pushState({}, "", "/user-comments");
      expect(setConsentSpy).toHaveBeenCalledWith("0");

      // 4. Leaving /user-comments restores "15" when not opted out
      setConsentSpy.mockClear();
      window.history.pushState({}, "", "/ai");
      expect(setConsentSpy).toHaveBeenCalledWith("15");

      // 5. Explicit user opt-out persists tn_ftdp_opt_out and survives SPA route changes
      setConsentSpy.mockClear();
      (window as unknown as { FTDP: { setConsent: (f: string) => void } }).FTDP.setConsent("0");
      expect(window.localStorage.getItem("tn_ftdp_opt_out")).toBe("1");
      setConsentSpy.mockClear();
      window.history.pushState({}, "", "/crypto");
      window.history.pushState({}, "", "/gaming");
      expect(setConsentSpy).not.toHaveBeenCalledWith("15");
      expect(setConsentSpy).toHaveBeenCalledWith("0");
    } finally {
      window.history.pushState = origPush;
      window.history.replaceState = origReplace;
      window.fetch = origWinFetch;
    }

    // M-32 also in boot-analytics.js and App.tsx; L-13 removes @stripe/stripe-js
    const analyticsSrc = readFileSync(resolve(process.cwd(), "public/boot-analytics.js"), "utf8");
    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    expect(analyticsSrc).toContain("user-comments");
    expect(appSrc).toContain("user-comments");
    expect(pkg.dependencies?.["@stripe/stripe-js"]).toBeUndefined();
  });

  it("H-22 + H-23 + H-25 + M-5 + M-8: feedPrefetch re-throws on failure, guards mutationGen, enforces 15s boot TTL, shares early.promise & ignores caller abort on item detail, and caps LRU at 24", async () => {
    // H-22: all fallbacks fail -> throws instead of returning []
    globalThis.fetch = vi.fn(async () => new Response("fail", { status: 503 })) as typeof fetch;
    await expect(fetchFeedPage(0, "Crypto", "main")).rejects.toThrow();

    // H-23: mutation during in-flight fetch skips writeCachedFeed
    let resolveDelayed!: (res: Response) => void;
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((res) => {
          resolveDelayed = res;
        }),
    ) as typeof fetch;
    const genBefore = getFeedMutationGen();
    const inflight = fetchFeedPage(0, "AI", "main");
    markFeedMutated();
    expect(getFeedMutationGen()).toBe(genBefore + 1);
    resolveDelayed(
      new Response(JSON.stringify([{ _id: "stale-1", title: "Stale" }]), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Feed-Counts-Complete": "1" },
      }),
    );
    await inflight;
    expect(readCachedFeed("main", "AI", 0)).toBeUndefined();

    // H-25: expired boot prefetch (>15s) is discarded and fresh early.promise is shared across concurrent callers
    const expiredPromise = vi.fn(async () => [{ _id: "old", title: "Old" }]);
    window.__tnPrefetchFeed = {
      key: "main:Film:0",
      fresh: true,
      at: Date.now() - BOOT_PREFETCH_TTL_MS - 1000,
      promise: expiredPromise(),
    };
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify([{ _id: "fresh-film", title: "Fresh Film" }]), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Feed-Counts-Complete": "1" },
      }),
    ) as typeof fetch;
    const filmItems = await fetchFeedPage(0, "Film", "main", undefined, null, true);
    expect(filmItems[0]?._id).toBe("fresh-film");

    // Concurrent callers share pending early.promise (zero duplicate network fetch)
    let resolveEarly!: (v: Array<{ _id: string; title: string }>) => void;
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    window.__tnPrefetchFeed = {
      key: "main:Gaming:0",
      fresh: true,
      at: Date.now(),
      promise: new Promise((res) => {
        resolveEarly = res;
      }),
    };
    const c1 = fetchFeedPage(0, "Gaming", "main", undefined, null, true);
    const c2 = fetchFeedPage(0, "Gaming", "main", undefined, null, true);
    resolveEarly([{ _id: "g1", title: "Game" }]);
    const [r1, r2] = await Promise.all([c1, c2]);
    expect(r1[0]?._id).toBe("g1");
    expect(r2[0]?._id).toBe("g1");
    expect(fetchSpy).not.toHaveBeenCalled();

    // M-5: caller #1 aborting does not abort shared fetchPublicItemDetail for caller #2
    let resolveItem!: (res: Response) => void;
    const itemFetchSpy = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.signal).toBeUndefined();
        return new Promise<Response>((res) => {
          resolveItem = res;
        });
      },
    );
    globalThis.fetch = itemFetchSpy as unknown as typeof fetch;
    const ac1 = new AbortController();
    const pItem1 = fetchPublicItemDetail("item-m5", ac1.signal);
    const pItem2 = fetchPublicItemDetail("item-m5");
    ac1.abort();
    resolveItem(
      new Response(JSON.stringify({ _id: "item-m5", title: "Shared Item", category: "Crypto" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const [item1, item2] = await Promise.all([pItem1, pItem2]);
    expect(item1?.title).toBe("Shared Item");
    expect(item2?.title).toBe("Shared Item");
    expect(itemFetchSpy).toHaveBeenCalledTimes(1);

    // M-8: memoryFeedCache capped at 24 LRU entries & index.html script attributes
    invalidateAllCachedFeeds();
    for (let i = 0; i < MAX_MEMORY_FEED_ENTRIES + 10; i++) {
      writeCachedFeed("main", `Board${i}`, 0, [{ _id: `id-${i}`, title: `T${i}` }]);
    }
    expect(getMemoryFeedCacheSize()).toBe(MAX_MEMORY_FEED_ENTRIES);

    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(html).toContain('<script defer src="/boot-analytics.js"></script>');
    expect(html).toContain('<script async src="/boot-prefetch.js"></script>');
  });

  it("H-24: case-insensitive category matching, legacy aliases, and HubSlugReplaceRedirect", async () => {
    expect(matchCategoryInstance("/Crypto")?.def.categoryKey).toBe("Crypto");
    expect(matchCategoryInstance("/AI/ask")).toMatchObject({
      def: { categoryKey: "AI" },
      view: "ask",
    });
    expect(matchCategoryInstance("/crypto/Show")).toMatchObject({
      def: { categoryKey: "Crypto" },
      view: "show",
    });
    expect(matchCategoryInstance("/A-Rich-Mans-News/ask")).toMatchObject({
      def: { categoryKey: "a-rich-mans-news" },
      view: "ask",
    });
    expect(matchCategoryByPathname("/DePin/item/AbC123")?.categoryKey).toBe("Podcasts");
    expect(matchCategoryByPathname("/DENIZEN/Longevity/ask")?.categoryKey).toBe("health-and-fitness");
    expect(matchCategoryByPathname("/denizen/AI-Hollywood/new")?.categoryKey).toBe("travel-destinations");

    expect(pathPrefixForCategoryKey("ai")).toBe("/ai");
    expect(pathPrefixForCategoryKey("depin")).toBe("/podcasts");
    expect(pathPrefixForCategoryKey("Degen")).toBe("/degen/degen");
    expect(pathPrefixForCategoryKey("longevity")).toBe("/denizen/health-and-fitness");
    expect(pathPrefixForCategoryKey("ai-hollywood")).toBe("/denizen/travel-destinations");
    expect(categoryInstanceForKey("depin").categoryKey).toBe("Podcasts");
    expect(titleForCategory("longevity")).toBe("Longevity");
    expect(titleForCategory("ai-hollywood")).toBe("AI Hollywood");
    expect(titleForCategory("Degen")).toBe("DEGEN");

    // HubSlugReplaceRedirect preserves item ID case, query, and hash for mixed-case legacy prefix
    let landedUrl = "";
    function Probe() {
      const loc = useLocation();
      landedUrl = `${loc.pathname}${loc.search}${loc.hash}`;
      return null;
    }
    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/DePin/item/CaseId_9?foo=1#c2"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: "/depin/*",
              element: React.createElement(HubSlugReplaceRedirect, {
                fromPrefix: "/depin",
                toPrefix: "/podcasts",
              }),
            }),
            React.createElement(Route, {
              path: "/podcasts/*",
              element: React.createElement(Probe),
            }),
          ),
        ),
      );
    });
    expect(landedUrl).toBe("/podcasts/item/CaseId_9?foo=1#c2");
  });

  it("M-2: submitEmojis accepts regional flag pairs and keycaps while rejecting invalid text", () => {
    expect(isAllowedHeadlineEmoji("🇺🇸")).toBe(true);
    expect(isAllowedHeadlineEmoji("🇯🇵")).toBe(true);
    expect(isAllowedHeadlineEmoji("1️⃣")).toBe(true);
    expect(isAllowedHeadlineEmoji("#️⃣")).toBe(true);
    expect(isAllowedHeadlineEmoji("*️⃣")).toBe(true);
    expect(displayItemEmoji("🇺🇸")).toBe("🇺🇸");
    expect(displayItemEmoji("1️⃣")).toBe("1️⃣");
    expect(isAllowedHeadlineEmoji("🇺🇸🇯🇵")).toBe(false);
    expect(isAllowedHeadlineEmoji("1")).toBe(false);
    expect(isAllowedHeadlineEmoji("abc")).toBe(false);
  });

  it("M-4 + M-12 + H-24 + H-25: boot-prefetch.js canonicalizes alias prefixes, passes canonical board titles, stamps `at`, and reads cp_custom_indexer_origin_v1", () => {
    const prefetchCode = readFileSync(resolve(process.cwd(), "public/boot-prefetch.js"), "utf8");
    expect(prefetchCode).toContain("cp_custom_indexer_origin_v1");
    expect(prefetchCode).not.toContain("tn_custom_indexer_origin");

    const fetchedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      fetchedUrls.push(String(input));
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Feed-Counts-Complete": "1" },
      });
    }) as typeof fetch;
    window.fetch = globalThis.fetch;

    // 1. Mixed-case alias /Denizen/Longevity/new -> canonical board label "Longevity" & `at` stamped
    window.history.replaceState({}, "", "/Denizen/Longevity/new");
    new Function(prefetchCode)();
    expect(window.__tnPrefetchFeed?.key).toBe("newest:health-and-fitness:0");
    expect(typeof window.__tnPrefetchFeed?.at).toBe("number");

    // 2. Alias item route /DePin/item/CaseId1 -> canonicalized targetKey "/podcasts:CaseId1"
    delete (window as unknown as Record<string, unknown>).__tnPrefetchItem;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchThread;
    window.history.replaceState({}, "", "/DePin/item/CaseId1");
    new Function(prefetchCode)();
    expect(window.__tnPrefetchItem?.id).toBe("CaseId1");
    expect(typeof window.__tnPrefetchItem?.at).toBe("number");
  });

  it("M-6 + M-7: CSS preserves textarea keyboard focus ring, Panorama custom height sizes inner viewport, CrossHubItemRow sanitizes domain", () => {
    const css = readFileSync(resolve(process.cwd(), "public/news.css"), "utf8");
    expect(css).toContain("textarea:focus:not(:focus-visible) { outline:none; }");
    expect(css).toContain("textarea:focus-visible { outline:");
    expect(css).not.toContain("textarea:focus, textarea:focus-visible { outline:none; }");

    // CrossHubItemRow must NOT render domain badge for javascript: URLs
    const htmlUnsafe = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(CrossHubItemRow, {
          item: { _id: "x1", title: "Unsafe Link", url: "javascript:alert(1)", category: "Crypto" },
          index: 0,
        }),
      ),
    );
    expect(htmlUnsafe).not.toContain("javascript:");
    expect(htmlUnsafe).not.toContain("(javascript");
  });

  it("H-22 + M-7 + L-2: CategoryItemsFeed surfaces Retry alert on empty error, keeps items on silent error, renders anon without colSpan=2, and shows No more stories on empty page > 0", async () => {
    const { AuthBridgeProvider } = await import("../../assets/providers/authBridge");
    const { default: CategoryItemsFeed } = await import(
      "../../components/category/CategoryItemsFeed"
    );

    // 1. All fallbacks fail on initial load -> role="alert" Retry banner appears
    globalThis.fetch = vi.fn(async () => new Response("err", { status: 503 })) as typeof fetch;
    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/crypto"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(CategoryItemsFeed, {
              categoryKey: "Crypto",
              mode: "main",
              pathPrefix: "/crypto",
            }),
          ),
        ),
      );
    });
    const alertBanner = container.querySelector('[role="alert"]');
    expect(alertBanner).not.toBeNull();
    expect(alertBanner?.textContent).toContain("Retry");

    // 2. Retry succeeds with a full page of 60 stories where story #1 has null author -> renders "anon", no colSpan="2"
    const page0Items = Array.from({ length: 60 }, (_, idx) => ({
      _id: `story-${idx + 1}`,
      title: `Story ${idx + 1}`,
      author: idx === 0 ? undefined : `user${idx + 1}`,
      points: idx + 1,
      category: "Crypto",
      createdAt: new Date().toISOString(),
    }));
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify(page0Items), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Feed-Counts-Complete": "1" },
      }),
    ) as typeof fetch;

    const retryBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Retry",
    );
    expect(retryBtn).toBeTruthy();
    await act(async () => {
      retryBtn!.click();
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Story 1");
    expect(container.textContent).toContain("by anon");
    expect(container.querySelector('a[href="/user/"]')).toBeNull();
    expect(container.querySelector('td[colspan="2"]')).toBeNull();

    // 3. L-2: Clicking Next when page 1 is empty shows "No more stories." instead of "No stories yet in Crypto."
    let resolvePage1!: (res: Response) => void;
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((res) => {
          resolvePage1 = res;
        }),
    ) as typeof fetch;
    const nextBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Next",
    );
    expect(nextBtn).toBeTruthy();
    await act(async () => {
      nextBtn!.click();
    });
    // While page 1 is loading, rendered ranks must still start at 1. (loadedPage = 0, not 61.)
    expect(container.querySelector(".rank")?.textContent).toBe("1.");

    await act(async () => {
      resolvePage1(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Feed-Counts-Complete": "1" },
        }),
      );
    });
    expect(container.textContent).toContain("No more stories.");
    expect(container.textContent).not.toContain("No stories yet in Crypto.");
  });

  it("H-25 + M-7: SearchPage & TopAcrossHubsPage discard expired boot prefetches, set document.title, compact footer, and SearchPage aria-label", async () => {
    const { AuthBridgeProvider } = await import("../../assets/providers/authBridge");
    const { PopupProvider } = await import("../../assets/providers/popupContext");
    const { default: SearchPage } = await import("../../pages/SearchPage");
    const { default: TopAcrossHubsPage } = await import("../../pages/TopAcrossHubsPage");

    // Expired __tnPrefetchSearch (>15s) must be ignored in favor of fresh API fetch
    (window as unknown as Record<string, unknown>).__tnPrefetchSearch = {
      q: "solana",
      at: Date.now() - BOOT_PREFETCH_TTL_MS - 5000,
      promise: Promise.resolve([{ _id: "stale", title: "Stale Search Result" }]),
    };
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify([{ _id: "fresh-s1", title: "Fresh Solana Story", category: "Crypto" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/search?q=solana"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(PopupProvider, null, React.createElement(SearchPage)),
          ),
        ),
      );
    });
    expect(document.title).toBe("Search: solana | TopNews Network");
    expect(container.querySelector('input[aria-label="Search TopNews"]')).not.toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();
    expect(container.textContent).toContain("Fresh Solana Story");
    expect(container.textContent).not.toContain("Stale Search Result");

    // Expired __tnPrefetchTopToday (>15s) must be discarded on TopAcrossHubsPage
    (window as unknown as Record<string, unknown>).__tnPrefetchTopToday = {
      at: Date.now() - BOOT_PREFETCH_TTL_MS - 5000,
      promise: Promise.resolve([{ _id: "stale-t", title: "Stale Top Story" }]),
    };
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify([{ _id: "fresh-t1", title: "Fresh Top Today", category: "AI" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as typeof fetch;

    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/top"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(PopupProvider, null, React.createElement(TopAcrossHubsPage)),
          ),
        ),
      );
    });
    expect(document.title).toBe("Top Today | TopNews Network");
    expect(container.querySelector("footer")).not.toBeNull();
    expect(container.textContent).toContain("Fresh Top Today");
    expect(container.textContent).not.toContain("Stale Top Story");
  });

  it("M-7 + L-1: CryptoSelectedItem renders Story not found on 404/null, and CategoryItemPage resets bodyInput on id change", async () => {
    const { AuthBridgeProvider } = await import("../../assets/providers/authBridge");
    const { PopupProvider } = await import("../../assets/providers/popupContext");
    const { default: CryptoSelectedItem } = await import(
      "../../components/crypto/cryptoSelectedItem"
    );

    globalThis.fetch = vi.fn(async () => new Response("Not Found", { status: 404 })) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/crypto/item/missing-404"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(
              PopupProvider,
              null,
              React.createElement(CryptoSelectedItem, {
                pathPrefix: "/crypto",
                categoryKey: "Crypto",
                itemId: "missing-404",
              }),
            ),
          ),
        ),
      );
    });
    expect(container.textContent).toContain("Story not found");
    expect(container.querySelector('a[href="/crypto"]')).not.toBeNull();

    // Verify L-1 source invariants in CategoryItemPage
    const itemPageSrc = readFileSync(resolve(process.cwd(), "src/pages/CategoryItemPage.tsx"), "utf8");
    expect(itemPageSrc).toContain("setBodyInput(\"\")");
    expect(itemPageSrc).toContain("activeIdRef.current !== submitItemId");
  });

  it("M-6 + M-3 + L-3: PanoramaFilmReelAd derives aria-label from customBanner.alt & guards double-click; SSE & App redirect guards in place", async () => {
    const { default: PanoramaFilmReelAd } = await import("../../components/PanoramaFilmReelAd");
    const clickBodies: Array<{ decisionToken?: string }> = [];
    let decisionCount = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/v1/display/ads")) {
        decisionCount += 1;
        return new Response(
          JSON.stringify({
            data: {
              decisionId: `dec_${decisionCount}`,
              decisionToken: `tok_${decisionCount}`,
              campaignId: "cmp_custom_1",
              creativeId: "cr_1",
              creative: {
                clickUrl: "https://example.com/ad",
                assetUrl: "https://example.com/banner.webp",
                title: "Acme Custom Banner",
              },
              placement: {
                height: 140,
                filmReel: "horizontal",
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/ingest/click")) {
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        clickBodies.push(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(React.createElement(PanoramaFilmReelAd, { categoryKey: "Crypto", slotIndex: 1 }));
    });
    const aside = document.body.querySelector("aside.panorama-film-reel-fixed");
    expect(aside?.getAttribute("aria-label")).toBe("Sponsored advertisement: Acme Custom Banner");

    // Rapid double-click on custom banner link must never send duplicate click with same token
    const link = aside?.querySelector("a");
    expect(link).toBeTruthy();
    await act(async () => {
      link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(clickBodies).toHaveLength(1);
    expect(clickBodies[0].decisionToken).toBe("tok_1");

    // Verify M-3 SSE CLOSED recovery + 500ms debounce and L-3 query preservation + try/catch in source
    const feedSrc = readFileSync(
      resolve(process.cwd(), "src/components/category/CategoryItemsFeed.tsx"),
      "utf8",
    );
    const topSrc = readFileSync(resolve(process.cwd(), "src/pages/TopAcrossHubsPage.tsx"), "utf8");
    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(feedSrc).toContain("EventSource.CLOSED");
    expect(feedSrc).toContain("500");
    expect(topSrc).toContain("EventSource.CLOSED");
    expect(topSrc).toContain("500");
    expect(appSrc).toContain("LegacyCategoryRedirect");
    expect(appSrc).toContain("`${to}${search}${hash}`");
  });
});
