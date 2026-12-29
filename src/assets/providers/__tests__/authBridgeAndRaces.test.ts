// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrivyBridgeSnapshot } from "../authBridge";

let mockPrivySyncCallback: ((snapshot: PrivyBridgeSnapshot) => void) | null = null;
let mockPrivyMountCount = 0;

vi.mock("../../lib/privyAppId", () => ({
  getResolvedPrivyAppId: () => "test-privy-app-id",
}));

vi.mock("../privyMount", () => ({
  default: function MockPrivyMount({
    onSync,
  }: {
    onSync: (snapshot: PrivyBridgeSnapshot) => void;
  }) {
    React.useEffect(() => {
      mockPrivyMountCount += 1;
      mockPrivySyncCallback = onSync;
    }, [onSync]);
    return null;
  },
}));

vi.mock("@commentzrus/protocol-sdk/browser", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@commentzrus/protocol-sdk/browser")>();
  return {
    ...actual,
    clearWebDelegatedSession: vi.fn(),
    clearWatchdogPosts: vi.fn(),
  };
});

import {
  clearWatchdogPosts,
  clearWebDelegatedSession,
} from "@commentzrus/protocol-sdk/browser";
import {
  AuthBridgeProvider,
  usePrivy,
  useViewerSession,
} from "../authBridge";
import { PopupProvider } from "../popupContext";
import { useItemVote } from "../../../hooks/useItemVote";
import { CommentTipButton } from "../../../components/commentProtocol/CommentTipButton";
import CommentReplyPage from "../../../pages/CommentReplyPage";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSnapshot(overrides: Partial<PrivyBridgeSnapshot> = {}): PrivyBridgeSnapshot {
  return {
    ready: true,
    authenticated: false,
    user: null,
    wallets: [],
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    linkWallet: vi.fn(),
    unlinkWallet: vi.fn(async () => {}),
    linkTwitter: vi.fn(),
    getAccessToken: vi.fn(async () => "privy-token-1"),
    signMessage: vi.fn(async () => ({ signature: "sig" })),
    ensureSolanaWallet: vi.fn(async () => null),
    ...overrides,
  };
}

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

describe("M-1, M-3, M-4 & M-6 runtime tests (jsdom)", () => {
  const originalFetch = globalThis.fetch;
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
    localStorage.clear();
    sessionStorage.clear();
    mockPrivySyncCallback = null;
    mockPrivyMountCount = 0;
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
    vi.useRealTimers();
    delete (window as unknown as { FTDP?: unknown }).FTDP;
    document.querySelectorAll('script[src*="fairtradedata.org"]').forEach((el) => el.remove());
  });

  it("M-1: logout runs full local cleanup even when Privy remote logout throws and ignores stale in-flight fetches", async () => {
    let resolveMeResponse!: (res: Response) => void;
    const pendingMePromise = new Promise<Response>((res) => {
      resolveMeResponse = res;
    });
    globalThis.fetch = vi.fn(() => pendingMePromise) as unknown as typeof fetch;

    localStorage.setItem("username", "alice");
    localStorage.setItem("privy:token", "secret-privy-token");
    localStorage.setItem("selectedItem", "item-123");
    window.history.pushState({}, "", "/profile");

    let latestPrivy!: ReturnType<typeof usePrivy>;
    let latestViewer!: ReturnType<typeof useViewerSession>;

    function Probe() {
      latestPrivy = usePrivy();
      latestViewer = useViewerSession();
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(AuthBridgeProvider, null, React.createElement(Probe)),
      );
    });
    // Wait for lazy MockPrivyMount to resolve
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPrivySyncCallback).not.toBeNull();

    const failingPrivyLogout = vi.fn(async () => {
      throw new Error("Privy network failure");
    });

    await act(async () => {
      mockPrivySyncCallback!(
        makeSnapshot({
          ready: true,
          authenticated: true,
          user: { id: "did:privy:alice" },
          logout: failingPrivyLogout,
          getAccessToken: vi.fn(async () => "alice-token"),
        }),
      );
    });
    expect(latestPrivy.authenticated).toBe(true);

    // Kick off in-flight refreshUpvotedIds while logged in as alice
    let upvotedPromise!: Promise<Set<string>>;
    await act(async () => {
      upvotedPromise = latestViewer.refreshUpvotedIds();
    });

    // Logout while remote Privy logout rejects
    let logoutError: unknown = null;
    await act(async () => {
      try {
        await latestPrivy.logout();
      } catch (err) {
        logoutError = err;
      }
    });
    expect(logoutError).toBeInstanceOf(Error);
    expect((logoutError as Error).message).toBe("Privy network failure");

    // Local session MUST still be completely cleared!
    expect(clearWebDelegatedSession).toHaveBeenCalled();
    expect(clearWatchdogPosts).toHaveBeenCalled();
    expect(localStorage.getItem("username")).toBeNull();
    expect(localStorage.getItem("privy:token")).toBeNull();
    expect(localStorage.getItem("selectedItem")).toBeNull();
    expect(latestPrivy.authenticated).toBe(false);
    expect(latestPrivy.user).toBeNull();
    expect(latestViewer.username).toBeNull();

    // Now resolve the stale in-flight /users/me response from before logout
    await act(async () => {
      resolveMeResponse(
        new Response(
          JSON.stringify({
            id: "user-alice",
            username: "alice",
            email: "alice@example.com",
            upvotedSubmissions: ["stale-item-999"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      await upvotedPromise;
      await Promise.resolve();
    });

    // Stale response MUST NOT resurrect alice's username or upvotedSubmissions!
    expect(latestViewer.username).toBeNull();
    expect(localStorage.getItem("username")).toBeNull();
    expect(latestViewer.upvotedSubmissionIds.size).toBe(0);
  });

  it("M-1: logout before deferred Privy hydration cancels timer and blocks cookie re-auth", async () => {
    vi.useFakeTimers();
    localStorage.setItem("username", "cached_alice");
    localStorage.setItem("privy:session", "cached-session");
    window.history.pushState({}, "", "/crypto");

    let latestPrivy!: ReturnType<typeof usePrivy>;
    function Probe() {
      latestPrivy = usePrivy();
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(AuthBridgeProvider, null, React.createElement(Probe)),
      );
    });
    expect(mockPrivyMountCount).toBe(0);

    // User logs out before the 1.8s deferred Privy hydration timer fires
    await act(async () => {
      await latestPrivy.logout();
    });

    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    // Deferred hydration timer was cancelled — Privy never auto-mounted to re-authenticate!
    expect(mockPrivyMountCount).toBe(0);
    expect(latestPrivy.authenticated).toBe(false);
    expect(localStorage.getItem("privy:session")).toBeNull();
  });

  it("M-3: useItemVote prevents double-vote race during pending getAccessToken and keeps onMutatingChange balanced", async () => {
    let resolveToken!: (tok: string | null) => void;
    const tokenPromise = new Promise<string | null>((res) => {
      resolveToken = res;
    });
    const fetchCalls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      fetchCalls.push(url);
      if (url.includes("/items/upVote/story-race-1")) {
        return new Response(
          JSON.stringify({
            id: "story-race-1",
            points: 11,
            category: "Crypto",
            protocolCommentId: "e".repeat(64),
            protocolCommentCid: "bafyracecid1234567890",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    localStorage.setItem("username", "voter");
    window.history.pushState({}, "", "/profile");

    const mutatingDeltas: Array<1 | -1> = [];
    const pointDeltas: number[] = [];
    let voteFn!: (id: string, isUpvote: boolean) => Promise<void>;

    function VoteProbe() {
      const { voteItem } = useItemVote<{
        points?: number;
        category?: string;
        protocolCommentId?: string | null;
        protocolCommentCid?: string | null;
      }>({
        pathPrefix: "/crypto",
        onOptimisticPoints: (_id, d) => pointDeltas.push(d),
        onMutatingChange: (d) => mutatingDeltas.push(d),
      });
      voteFn = voteItem;
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(AuthBridgeProvider, null, React.createElement(VoteProbe)),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      mockPrivySyncCallback!(
        makeSnapshot({
          ready: true,
          authenticated: true,
          user: { id: "did:privy:voter" },
          getAccessToken: vi.fn(() => tokenPromise),
        }),
      );
    });

    // Fire two rapid concurrent clicks BEFORE getAccessToken() resolves
    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = voteFn("story-race-1", true);
      p2 = voteFn("story-race-1", true);
    });

    await act(async () => {
      resolveToken("fresh-vote-token");
      await Promise.all([p1, p2]);
    });

    const upvoteApiCalls = fetchCalls.filter((u) => u.includes("/items/upVote/story-race-1"));
    expect(upvoteApiCalls).toHaveLength(1);
    expect(pointDeltas).toEqual([1]);
    expect(mutatingDeltas).toEqual([1, -1]);
  });

  it("M-3: CommentTipButton sendingRef prevents duplicate tips on rapid double-click", async () => {
    let resolveToken!: (tok: string | null) => void;
    const tokenPromise = new Promise<string | null>((res) => {
      resolveToken = res;
    });
    const tipCalls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/wallets/me/tip")) {
        tipCalls.push(url);
        return new Response(JSON.stringify({ amountUsdc: 1 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    localStorage.setItem("username", "tipper");
    window.history.pushState({}, "", "/profile");

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(CommentTipButton, {
              commentId: "comment-tip-1",
              authorLabel: "recipient_user",
              hasCanonicalAuthor: true,
            }),
          ),
        ),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      mockPrivySyncCallback!(
        makeSnapshot({
          ready: true,
          authenticated: true,
          user: { id: "did:privy:tipper" },
          getAccessToken: vi.fn(() => tokenPromise),
        }),
      );
    });

    // Open tip form
    const openBtn = container.querySelector<HTMLButtonElement>("button.cp-tip-link");
    expect(openBtn).not.toBeNull();
    await act(async () => {
      openBtn!.click();
    });

    const sendBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "send",
    );
    expect(sendBtn).toBeDefined();

    // Dispatch two synchronous clicks before React disables button or token resolves
    await act(async () => {
      sendBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      sendBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      resolveToken("tip-token-123");
      await Promise.resolve();
    });

    expect(tipCalls).toHaveLength(1);
  });

  it("M-4 + C-4 + H-8: public/boot-ftdp.js skips FTDP.init on sensitive routes, disables forms/cookies/cookieBridge, and drops /v1/records fetches on sensitive routes", async () => {
    const ftdpScript = readFileSync(resolve(process.cwd(), "public/boot-ftdp.js"), "utf8");
    const initSpy = vi.fn();
    const underlyingFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    window.fetch = underlyingFetch as unknown as typeof fetch;

    for (const sensitivePath of [
      "/profile",
      "/profile/badges",
      "/admin",
      "/humanity",
      "/a-rich-mans-news",
      "/a-rich-mans-news/item/1",
      "/user-votes",
      "/crypto-profile-jobs",
    ]) {
      window.history.pushState({}, "", sensitivePath);
      (window as unknown as { FTDP?: { init: typeof initSpy } }).FTDP = { init: initSpy };

      new Function(ftdpScript)();
      expect(initSpy).not.toHaveBeenCalled();

      // H-8: Deferred FTDP 80ms timer posting to /v1/records on a sensitive route MUST be dropped
      const droppedRes = await window.fetch("https://ftdp-node-production.up.railway.app/v1/records", {
        method: "POST",
        body: JSON.stringify({ event: "page_view" }),
      });
      expect(droppedRes.status).toBe(204);
      expect(underlyingFetch).not.toHaveBeenCalled();
    }

    // Public route: initializes self-hosted SRI FTDP v1.7.0 Free Compliance Suite SDK with forms/cookies/cookieBridge disabled
    window.history.pushState({}, "", "/crypto");
    (window as unknown as { FTDP?: { init: typeof initSpy } }).FTDP = { init: initSpy };
    new Function(ftdpScript)();
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(initSpy.mock.calls[0][0]).toMatchObject({
      endpoint: "https://ftdp-node-production.up.railway.app",
      deploymentId: "0xaaeacf84f85627f6c94760b41d5592e0917a866f3c293997c1459eb17365fbe4",
      namespace: "topnews.network",
      consentFlags: "15",
      cookieBridge: false,
      payoutRail: "solana-usdc",
      contributorSolanaWallet: "dga7yi2pqYoMghGa21GrikdGiHNXZirx9gKSHfGRFmr",
      autoCapture: {
        pageViews: true,
        clicks: true,
        scrollDepth: true,
        forms: false,
        cookies: false,
      },
      compliance: {
        plan: "free-community",
        policyVersion: "2026-04",
        jurisdiction: "AUTO",
        defaultListSlug: "default-contacts",
      },
    });

    // Public route allows /v1/records through to underlying fetch
    const allowedRes = await window.fetch("https://ftdp-node-production.up.railway.app/v1/records", {
      method: "POST",
    });
    expect(allowedRes.status).toBe(200);
    expect(underlyingFetch).toHaveBeenCalledTimes(1);
  });

  it("M-4 (AuthBridge): resolveUsername returns null when unauthenticated and namespaces cached username by privyUserId", async () => {
    localStorage.setItem("username", "stale_legacy_user");
    localStorage.setItem("tn:username:did:privy:other", "other_user");
    window.history.pushState({}, "", "/profile");

    let latestViewer!: ReturnType<typeof useViewerSession>;
    function Probe() {
      latestViewer = useViewerSession();
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(React.createElement(AuthBridgeProvider, null, React.createElement(Probe)));
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Unauthenticated: resolveUsername MUST return null (never stale localStorage("username")!)
    expect(await latestViewer.resolveUsername()).toBeNull();
    expect(latestViewer.username).toBeNull();

    // Authenticated as user A when /users/me fails -> must NOT return user B's cached username
    globalThis.fetch = vi.fn(async () => new Response("Server Error", { status: 500 })) as typeof fetch;
    await act(async () => {
      mockPrivySyncCallback!(
        makeSnapshot({
          ready: true,
          authenticated: true,
          user: { id: "did:privy:user-a" },
          getAccessToken: vi.fn(async () => "tok-a"),
        }),
      );
      await Promise.resolve();
    });
    let resolvedA: string | null = "unset";
    await act(async () => {
      resolvedA = await latestViewer.resolveUsername();
    });
    expect(resolvedA).toBeNull();

    // When user A has its own namespaced cache, transient /users/me error returns user A's cache
    localStorage.setItem("tn:username:did:privy:user-a", "alice_a");
    let resolvedCached: string | null = null;
    await act(async () => {
      resolvedCached = await latestViewer.resolveUsername();
    });
    expect(resolvedCached).toBe("alice_a");
  });

  it("M-6: CommentReplyPage redirects a-rich-mans-news comments loaded on public routes to /a-rich-mans-news/comments/...", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/v1/comment/og69_comment_99")) {
        return new Response(
          JSON.stringify({
            id: "og69_comment_99",
            authorWallet: "So11111111111111111111111111111111111111112",
            authorUsername: "og69_whale",
            parentId: null,
            body: "Top secret OG69 alpha",
            cid: "bafyog69replycid123456",
            targetId: "https://topnews.network/a-rich-mans-news/item/secret-story",
            score: 5,
            upvotes: 5,
            downvotes: 0,
            commitmentStatus: "pending",
            createdAt: "2026-12-26T00:00:00.000Z",
            replies: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    let observedPath = "";
    function GateDestination() {
      const loc = useLocation();
      observedPath = `${loc.pathname}${loc.search}`;
      return React.createElement("div", { id: "og69-gate-dest" }, observedPath);
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/crypto/comments/selected/og69_comment_99"] },
          React.createElement(
            AuthBridgeProvider,
            null,
            React.createElement(
              PopupProvider,
              null,
              React.createElement(
                Routes,
                null,
                React.createElement(Route, {
                  path: "/crypto/comments/selected/:id",
                  element: React.createElement(CommentReplyPage),
                }),
                React.createElement(Route, {
                  path: "/a-rich-mans-news/comments/selected/:id",
                  element: React.createElement(GateDestination),
                }),
              ),
            ),
          ),
        ),
      );
    });

    // Wait for async fetchSingleComment + navigation
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(observedPath).toBe("/a-rich-mans-news/comments/selected/og69_comment_99");
    expect(container.textContent).not.toContain("Top secret OG69 alpha");
    expect(localStorage.getItem("selectedItem")).toBeNull();
  });
});
