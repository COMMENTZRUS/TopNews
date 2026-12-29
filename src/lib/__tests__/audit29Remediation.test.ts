// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WalletLike } from "../../assets/providers/authBridge";
import { getInjectedSolanaProvider } from "../solanaRpc";
import { selectAllSolanaWallets, selectSolanaWallet } from "../usdcTransfers";
import {
  clearRichMansGrantCache,
  hasFreshRichMansSessionGrant,
  setRichMansSessionGrant,
} from "../richMansGrantCache";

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

describe("Audit29 Frontend Remediation Suite (H-7, H-9, H-18, L-2, L-5)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    Object.defineProperty(window, "localStorage", { value: local, configurable: true });
    Object.defineProperty(window, "sessionStorage", { value: session, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    clearRichMansGrantCache();
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    delete (window as unknown as { phantom?: unknown }).phantom;
    delete (window as unknown as { solflare?: unknown }).solflare;
    delete (window as unknown as { solana?: unknown }).solana;
    delete (window as unknown as { clarity?: unknown }).clarity;
    delete (window as unknown as { gtag?: unknown }).gtag;
    delete (window as unknown as { dataLayer?: unknown }).dataLayer;
    delete (window as unknown as { __tnSyncAnalyticsRoute?: unknown }).__tnSyncAnalyticsRoute;
    delete (window as unknown as { __tnAnalyticsPopstateInstalled?: unknown }).__tnAnalyticsPopstateInstalled;
    delete (window as unknown as Record<string, unknown>)["ga-disable-G-XLSN4GZ9PP"];
    document.querySelectorAll('script[src*="clarity.ms"]').forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  it("H-7: boot-analytics.js gates Clarity & GA4 on sensitive routes, stops Clarity on SPA entry, and strips code/state/stripe_session_id", () => {
    const analyticsCode = readFileSync(resolve(process.cwd(), "public/boot-analytics.js"), "utf8");
    const origPush = window.history.pushState.bind(window.history);
    const origReplace = window.history.replaceState.bind(window.history);

    try {
      // 1. Direct load on sensitive route: GA4 disabled, Clarity NOT injected
      window.history.replaceState({}, "", "/profile/humanity-callback?code=secret&state=xyz");
      new Function(analyticsCode)();
      expect((window as unknown as Record<string, unknown>)["ga-disable-G-XLSN4GZ9PP"]).toBe(true);
      expect(document.querySelector('script[src*="clarity.ms"]')).toBeNull();

      // 2. Navigate to public route with sensitive query params -> GA4 strips code/state/stripe_session_id, Clarity loads
      window.history.pushState(
        {},
        "",
        "/crypto?foo=bar&code=oauth123&state=st456&stripe_session_id=cs_live_789",
      );
      expect((window as unknown as Record<string, unknown>)["ga-disable-G-XLSN4GZ9PP"]).toBe(false);
      expect(document.querySelector('script[src*="clarity.ms"]')).not.toBeNull();

      const dataLayer = (window as unknown as { dataLayer: unknown[] }).dataLayer;
      const configCall = dataLayer.find((entry) => {
        const arr = Array.from(entry as ArrayLike<unknown>);
        return arr[0] === "config" && arr[1] === "G-XLSN4GZ9PP";
      });
      expect(configCall).toBeTruthy();
      const configOpts = Array.from(configCall as ArrayLike<unknown>)[2] as {
        page_location: string;
        page_path: string;
      };
      expect(configOpts.page_location).toContain("foo=bar");
      expect(configOpts.page_location).not.toContain("oauth123");
      expect(configOpts.page_location).not.toContain("st456");
      expect(configOpts.page_location).not.toContain("cs_live_789");
      expect(configOpts.page_path).toBe("/crypto?foo=bar");

      // 3. SPA transition into sensitive route (/user-votes, /messages) stops Clarity & disables GA4
      const claritySpy = vi.fn();
      (window as unknown as { clarity: typeof claritySpy }).clarity = claritySpy;
      window.history.pushState({}, "", "/user-votes");
      expect((window as unknown as Record<string, unknown>)["ga-disable-G-XLSN4GZ9PP"]).toBe(true);
      expect(claritySpy).toHaveBeenCalledWith("consent", false);
      expect(claritySpy).toHaveBeenCalledWith("stop");
    } finally {
      window.history.pushState = origPush;
      window.history.replaceState = origReplace;
    }
  });

  it("H-9: prefers linked external -> linked embedded Solana wallet over any unlinked browser extension", () => {
    const UNLINKED_EXT = "UnlinkedPhantom11111111111111111111111111111";
    const LINKED_EMB = "LinkedEmbedded111111111111111111111111111111";
    const LINKED_EXT = "LinkedSolflare111111111111111111111111111111";

    const walletsOnlyEmbeddedLinked: WalletLike[] = [
      { address: UNLINKED_EXT, chainType: "solana", isEmbedded: false, walletClientType: "phantom" },
      { address: LINKED_EMB, chainType: "solana", isEmbedded: true, walletClientType: "privy" },
    ];
    expect(selectSolanaWallet(walletsOnlyEmbeddedLinked, [LINKED_EMB])?.address).toBe(LINKED_EMB);

    const walletsBothLinked: WalletLike[] = [
      { address: UNLINKED_EXT, chainType: "solana", isEmbedded: false, walletClientType: "phantom" },
      { address: LINKED_EMB, chainType: "solana", isEmbedded: true, walletClientType: "privy" },
      { address: LINKED_EXT, chainType: "solana", isEmbedded: false, walletClientType: "solflare" },
    ];
    expect(
      selectAllSolanaWallets(walletsBothLinked, [LINKED_EXT, LINKED_EMB]).map((w) => w.address),
    ).toEqual([LINKED_EXT, LINKED_EMB]);
    expect(selectSolanaWallet(walletsBothLinked, [LINKED_EXT, LINKED_EMB])?.address).toBe(
      LINKED_EXT,
    );

    // getInjectedSolanaProvider refuses to return an unlinked connected Phantom when allowedAddresses is provided
    (window as unknown as { phantom: unknown }).phantom = {
      solana: {
        isPhantom: true,
        publicKey: { toBase58: () => UNLINKED_EXT },
        connect: vi.fn(),
      },
    };
    expect(
      getInjectedSolanaProvider(LINKED_EMB, "privy", {
        allowedAddresses: [LINKED_EMB],
        requireAddressMatch: true,
      }),
    ).toBeNull();
    expect(
      getInjectedSolanaProvider(LINKED_EMB, "phantom", {
        allowedAddresses: [LINKED_EMB],
      }),
    ).toBeNull();
  });

  it("H-18 + L-2 + L-5: privyMount avoids unauthenticated /wallets/solana-rpc, news.css widens #hnmain to 820px, and clearRichMansGrantCache clears cache", () => {
    const privyMountSrc = readFileSync(
      resolve(process.cwd(), "src/assets/providers/privyMount.tsx"),
      "utf8",
    );
    expect(privyMountSrc).not.toContain("createSolanaRpc(getSolanaRpcEndpoint())");

    const css = readFileSync(resolve(process.cwd(), "public/news.css"), "utf8");
    expect(css).toMatch(/@media only screen and \(max-width:\s*820px\)[\s\S]*?#hnmain[\s\S]*?min-width:\s*0/);
    expect(css).toContain(".titleline > .tn-title-main");

    setRichMansSessionGrant("did:privy:u1", "0x1111");
    expect(hasFreshRichMansSessionGrant("did:privy:u1", "0x1111")).toBe(true);
    clearRichMansGrantCache();
    expect(hasFreshRichMansSessionGrant("did:privy:u1", "0x1111")).toBe(false);
  });

  it("M-20: boot-prefetch.js respects optional <meta name='tn-api-origin'> with Railway fallback", () => {
    const prefetchSrc = readFileSync(resolve(process.cwd(), "public/boot-prefetch.js"), "utf8");
    expect(prefetchSrc).toContain('meta[name="tn-api-origin"]');
    expect(prefetchSrc).toContain("https://topnews-api-production.up.railway.app");
  });

  it("L-5: renders checking state in RichMansNftGate during status === checking instead of flashing Yes/No", async () => {
    const { RichMansNftGate } = await import("../../components/RichMansNftGate");
    // Un-mocked AuthBridgeProvider with a stored session keeps ready=false -> status="checking"
    const { AuthBridgeProvider } = await import("../../assets/providers/authBridge");
    const { PopupProvider } = await import("../../assets/providers/popupContext");
    localStorage.setItem("privy:session", "active");
    window.history.pushState({}, "", "/crypto");

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/a-rich-mans-news"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(
              PopupProvider,
              null,
              React.createElement(
                RichMansNftGate,
                null,
                React.createElement("div", null, "Secret"),
              ),
            ),
          ),
        ),
      );
    });

    expect(container.textContent).toContain("Checking your connected wallet for an Original Sixty Nine NFT");
    expect(container.textContent).not.toContain("Yes, I'm rich");
    expect(container.textContent).not.toContain("No, I'm poor");
    localStorage.clear();
  });
});
