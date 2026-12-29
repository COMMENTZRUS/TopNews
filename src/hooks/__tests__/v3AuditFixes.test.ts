// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TOPNEWS_APP_ID,
  clearWatchdogPosts,
  clearWebDelegatedSession,
  computeTargetHashAsync,
  getOrCreateWebDelegatedSession,
  loadWatchdogPosts,
  recordWatchdogPost,
  signWebCommentPayload,
  type CanonicalCommentV1,
} from "@commentzrus/protocol-sdk/browser";
import type { WalletLike } from "../../assets/providers/authBridge";
import type { LegacyComment } from "../../lib/commentProtocol/constants";

const mockAuthState = {
  ready: true,
  authenticated: true,
  user: { id: "did:privy:test-user" } as { id: string } | null,
  wallets: [] as WalletLike[],
  login: vi.fn(),
  linkWallet: vi.fn(),
  getAccessToken: vi.fn<() => Promise<string | null>>(async () => "privy-test-token"),
  signMessage: vi.fn(async () => ({ signature: "mock-sig" })),
  ensureSolanaWallet: vi.fn<() => Promise<string | null>>(async () => null),
  resolveUsername: vi.fn<() => Promise<string | null>>(async () => "og69_member"),
  username: "og69_member" as string | null,
  upvotedSubmissionIds: new Set<string>(),
  markItemUpvotedLocal: vi.fn(),
  markCommentUpvotedLocal: vi.fn(),
};

vi.mock("../../assets/providers/authBridge", () => ({
  usePrivy: () => ({
    ready: mockAuthState.ready,
    authenticated: mockAuthState.authenticated,
    user: mockAuthState.user,
    login: mockAuthState.login,
    linkWallet: mockAuthState.linkWallet,
    getAccessToken: mockAuthState.getAccessToken,
  }),
  useWallets: () => ({
    wallets: mockAuthState.wallets,
    ensureSolanaWallet: mockAuthState.ensureSolanaWallet,
  }),
  useSignMessage: () => ({
    signMessage: mockAuthState.signMessage,
  }),
  useViewerSession: () => ({
    resolveUsername: mockAuthState.resolveUsername,
    username: mockAuthState.username,
    upvotedSubmissionIds: mockAuthState.upvotedSubmissionIds,
    markItemUpvotedLocal: mockAuthState.markItemUpvotedLocal,
    markCommentUpvotedLocal: mockAuthState.markCommentUpvotedLocal,
  }),
}));

vi.mock("../../components/layout/HnPageShell", () => ({
  CategoryNavLinks: () => null,
  HnPageShell: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children),
}));

vi.mock("../../components/commentProtocol/HumanityPayoutPrompt", () => ({
  HumanityPayoutPrompt: () => null,
}));

import {
  BoardPrizePoolBar,
  fetchBoardPrizePoolData,
} from "../../components/category/BoardPrizePoolBar";
import {
  CANONICAL_FORCE_INCLUDE_INBOX,
  ForceIncludeWatchdogBar,
  SPL_MEMO_V2_PROGRAM_ID,
} from "../../components/commentProtocol/ForceIncludeWatchdogBar";
import { itemThreadTargetUrl } from "../../lib/commentProtocol/constants";
import CommentReplyPage from "../../pages/CommentReplyPage";
import { useCommentVote } from "../useCommentVote";
import { useItemVote } from "../useItemVote";
import {
  selectConnectedSolanaFallbackWallet,
  useProtocolCommentSubmit,
} from "../useProtocolCommentSubmit";

function makeMount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  return {
    container,
    render(el: React.ReactElement) {
      act(() => {
        root.render(el);
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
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

function installMemoryStorage(): void {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  Object.defineProperty(window, "localStorage", { value: local, configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: session, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
}

describe("TopNews v3 audit fixes (hooks, CommentReplyPage, ForceIncludeWatchdogBar & BoardPrizePoolBar)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    installMemoryStorage();
    clearWatchdogPosts();
    mockAuthState.ready = true;
    mockAuthState.authenticated = true;
    mockAuthState.user = { id: "did:privy:test-user" };
    mockAuthState.wallets = [];
    mockAuthState.username = "og69_member";
    mockAuthState.upvotedSubmissionIds = new Set<string>();
    mockAuthState.login.mockReset();
    mockAuthState.linkWallet.mockReset();
    mockAuthState.getAccessToken.mockReset();
    mockAuthState.getAccessToken.mockResolvedValue("privy-test-token");
    mockAuthState.signMessage.mockReset();
    mockAuthState.ensureSolanaWallet.mockReset();
    mockAuthState.ensureSolanaWallet.mockResolvedValue(null);
    mockAuthState.resolveUsername.mockReset();
    mockAuthState.resolveUsername.mockResolvedValue("og69_member");
    mockAuthState.markItemUpvotedLocal.mockReset();
    mockAuthState.markCommentUpvotedLocal.mockReset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearWatchdogPosts();
    vi.restoreAllMocks();
  });

  describe("L-V3-8: selectConnectedSolanaFallbackWallet", () => {
    const linkedSolAddr = "So11111111111111111111111111111111111111112";
    const embeddedSolAddr = "4gABtW8PD8chWvGgW32KxHMPF3L4rv2qqSRUFY96XSet";
    const liveExtSolAddr = "dga7yi2pqYoMghGa21GrikdGiHNXZirx9gKSHfGRFmr";

    it("returns null when only disconnected linked Solana wallets exist", () => {
      const wallets: WalletLike[] = [
        {
          address: linkedSolAddr,
          chainType: "solana",
          isEmbedded: false,
          signerSource: "linked",
        },
      ];
      expect(selectConnectedSolanaFallbackWallet(wallets)).toBeNull();
    });

    it("returns live embedded wallet instead of disconnected linked external wallet", () => {
      const wallets: WalletLike[] = [
        {
          address: linkedSolAddr,
          chainType: "solana",
          isEmbedded: false,
          signerSource: "linked",
        },
        {
          address: embeddedSolAddr,
          chainType: "solana",
          isEmbedded: true,
          signerSource: "live",
        },
      ];
      expect(selectConnectedSolanaFallbackWallet(wallets)?.address).toBe(embeddedSolAddr);
    });

    it("prefers live connected external Solana wallet over live embedded wallet", () => {
      const wallets: WalletLike[] = [
        {
          address: embeddedSolAddr,
          chainType: "solana",
          isEmbedded: true,
          signerSource: "live",
        },
        {
          address: liveExtSolAddr,
          chainType: "solana",
          isEmbedded: false,
          signerSource: "live",
        },
      ];
      expect(selectConnectedSolanaFallbackWallet(wallets)?.address).toBe(liveExtSolAddr);
    });

    it("ignores non-Solana wallets", () => {
      const wallets: WalletLike[] = [
        {
          address: "0x1111111111111111111111111111111111111111",
          chainType: "ethereum",
          isEmbedded: false,
          signerSource: "live",
        },
      ];
      expect(selectConnectedSolanaFallbackWallet(wallets)).toBeNull();
    });
  });

  describe("M-V3-10: useItemVote synchronous pendingIdsRef lock before await getAccessToken()", () => {
    it("blocks concurrent double-votes while getAccessToken() is still pending and releases lock in finally", async () => {
      let resolveToken!: (tok: string | null) => void;
      const deferredToken = new Promise<string | null>((resolve) => {
        resolveToken = resolve;
      });
      mockAuthState.getAccessToken.mockImplementationOnce(() => deferredToken);

      const fetchSpy = vi.fn(async () =>
        new Response(
          JSON.stringify({ _id: "item-race-1", points: 11, category: "a-rich-mans-news" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const onOptimisticPoints = vi.fn();
      const onMutatingChange = vi.fn();
      let capturedVoteItem!: (itemId: string, isUpvote: boolean) => Promise<void>;

      function Harness() {
        const { voteItem } = useItemVote({
          pathPrefix: "/a-rich-mans-news",
          onOptimisticPoints,
          onMutatingChange,
        });
        capturedVoteItem = voteItem;
        return null;
      }

      const mount = makeMount();
      mount.render(React.createElement(Harness));

      let p1!: Promise<void>;
      let p2!: Promise<void>;
      await act(async () => {
        p1 = capturedVoteItem("item-race-1", true);
        p2 = capturedVoteItem("item-race-1", true);
      });

      expect(mockAuthState.getAccessToken).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveToken("fresh-token-1");
        await Promise.all([p1, p2]);
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(onOptimisticPoints).toHaveBeenCalledTimes(1);
      expect(onOptimisticPoints).toHaveBeenCalledWith("item-race-1", 1);
      expect(onMutatingChange).toHaveBeenNthCalledWith(1, 1);
      expect(onMutatingChange).toHaveBeenNthCalledWith(2, -1);

      // Verify lock releases cleanly when getAccessToken returns null
      mockAuthState.getAccessToken.mockResolvedValueOnce(null);
      await act(async () => {
        await capturedVoteItem("item-race-1", false);
      });
      expect(mockAuthState.login).toHaveBeenCalledTimes(1);
      expect(onMutatingChange).toHaveBeenCalledTimes(2);

      // Subsequent vote proceeds without deadlock
      mockAuthState.getAccessToken.mockResolvedValueOnce("fresh-token-2");
      await act(async () => {
        await capturedVoteItem("item-race-1", false);
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      mount.unmount();
    });
  });

  describe("H-V3-1: useCommentVote, useProtocolCommentSubmit & CommentReplyPage on a-rich-mans-news", () => {
    it("allows voting on private a-rich-mans-news legacy comments/replies via TopNews-API while skipping non-private legacy comments", async () => {
      const calls: Array<{ url: string; method: string; auth: string }> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({ url, method: init?.method ?? "GET", auth: headers.Authorization ?? "" });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const onAdjustPoints = vi.fn();
      let capturedVote!: ReturnType<typeof useCommentVote>["handleVoteComment"];

      function Harness() {
        const { handleVoteComment } = useCommentVote({ onAdjustPoints });
        capturedVote = handleVoteComment;
        return null;
      }

      const mount = makeMount();
      mount.render(React.createElement(Harness));

      // Non-private legacy comment must remain skipped
      await act(async () => {
        await capturedVote("legacy-crypto-1", true, true, undefined, { category: "Crypto" });
      });
      expect(calls).toHaveLength(0);
      expect(onAdjustPoints).not.toHaveBeenCalled();

      // Private legacy comment upvote -> PUT /comments/upVote/:id
      await act(async () => {
        await capturedVote("priv-c1", true, true, undefined, {
          category: "a-rich-mans-news",
          isReply: false,
        });
      });
      // Private legacy reply unvote -> PUT /replies/downVote/:id
      await act(async () => {
        await capturedVote("priv-r1", false, true, undefined, {
          category: "a-rich-mans-news",
          isReply: true,
        });
      });

      expect(calls).toHaveLength(2);
      expect(calls[0].method).toBe("PUT");
      expect(calls[0].url.endsWith("/comments/upVote/priv-c1")).toBe(true);
      expect(calls[0].auth).toBe("Bearer privy-test-token");
      expect(calls[1].method).toBe("PUT");
      expect(calls[1].url.endsWith("/replies/downVote/priv-r1")).toBe(true);
      expect(calls[1].auth).toBe("Bearer privy-test-token");
      expect(
        calls.some(
          (c) => c.url.includes("commentprotocol.com") || c.url.includes("/api/comment-protocol"),
        ),
      ).toBe(false);
      expect(onAdjustPoints).toHaveBeenNthCalledWith(1, "priv-c1", 1);
      expect(onAdjustPoints).toHaveBeenNthCalledWith(2, "priv-r1", -1);

      mount.unmount();
    });

    it("does not require a Solana wallet when submitting private a-rich-mans-news comments or replies", async () => {
      mockAuthState.wallets = [];
      mockAuthState.user = null;

      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({ url, method: init?.method ?? "GET", body });
        if (url.endsWith("/replies")) {
          return new Response(
            JSON.stringify({
              _id: "priv-reply-new",
              id: "priv-reply-new",
              reply: (body as { reply?: string })?.reply,
              commentId: (body as { parentId?: string })?.parentId,
              points: 1,
              createdAt: "2026-12-26T12:00:00.000Z",
              author: "og69_member",
              replies: [],
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            _id: "priv-comment-new",
            id: "priv-comment-new",
            category: "a-rich-mans-news",
            comment: (body as { comment?: string })?.comment,
            item: (body as { itemId?: string })?.itemId,
            points: 1,
            createdAt: "2026-12-26T12:00:00.000Z",
            author: "og69_member",
            replies: [],
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      let capturedSubmit!: ReturnType<typeof useProtocolCommentSubmit>["submitComment"];
      function Harness() {
        const { submitComment } = useProtocolCommentSubmit();
        capturedSubmit = submitComment;
        return null;
      }

      const mount = makeMount();
      mount.render(React.createElement(Harness));

      const results: Array<LegacyComment | null> = [];
      await act(async () => {
        results.push(
          await capturedSubmit({
            body: "No wallet needed on OG69 board",
            pathPrefix: "/a-rich-mans-news",
            itemId: "priv-item-42",
          }),
        );
      });
      await act(async () => {
        results.push(
          await capturedSubmit({
            body: "Nested reply without wallet",
            pathPrefix: "/a-rich-mans-news",
            itemId: "priv-item-42",
            parentId: "priv-comment-new",
          }),
        );
      });

      expect(mockAuthState.ensureSolanaWallet).not.toHaveBeenCalled();
      expect(mockAuthState.signMessage).not.toHaveBeenCalled();
      expect(results[0]?._id).toBe("priv-comment-new");
      expect(results[1]?._id).toBe("priv-reply-new");
      expect(calls).toHaveLength(2);
      expect(calls[0].url.endsWith("/comments")).toBe(true);
      expect(calls[1].url.endsWith("/replies")).toBe(true);
      expect(calls[1].body).toEqual({
        parentId: "priv-comment-new",
        reply: "Nested reply without wallet",
      });

      mount.unmount();
    });

    it("CommentReplyPage preserves parentId on a-rich-mans-news legacy comments and posts to POST /replies", async () => {
      const calls: Array<{ url: string; method: string; body: unknown }> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({ url, method: init?.method ?? "GET", body });

        if (url.includes("/comments/comments/findbyIds")) {
          return new Response(
            JSON.stringify([
              {
                _id: "priv-parent-c1",
                id: "priv-parent-c1",
                category: "a-rich-mans-news",
                comment: "OG69 parent comment",
                item: "priv-item-77",
                points: 5,
                createdAt: "2026-12-26T10:00:00.000Z",
                author: "whale1",
                replies: [],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.endsWith("/replies") && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              _id: "priv-child-r1",
              id: "priv-child-r1",
              reply: (body as { reply?: string })?.reply,
              commentId: (body as { parentId?: string })?.parentId,
              points: 1,
              createdAt: "2026-12-26T10:05:00.000Z",
              author: "og69_member",
              replies: [],
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const mount = makeMount();
      mount.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/a-rich-mans-news/comments/selected/priv-parent-c1?item=priv-item-77"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: "/a-rich-mans-news/comments/selected/:id",
              element: React.createElement(CommentReplyPage),
            }),
            React.createElement(Route, {
              path: "/a-rich-mans-news/item/:id",
              element: React.createElement("div", null, "Navigated to thread"),
            }),
          ),
        ),
      );

      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });

      const textarea = mount.container.querySelector("textarea#reply") as HTMLTextAreaElement | null;
      expect(textarea).not.toBeNull();
      await act(async () => {
        setInputValue(textarea!, "Nested reply from CommentReplyPage");
      });

      const submitBtn = Array.from(mount.container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Reply",
      );
      expect(submitBtn).toBeDefined();
      await act(async () => {
        submitBtn!.click();
        await new Promise((r) => setTimeout(r, 30));
      });

      const postReplyCall = calls.find(
        (c) => c.method === "POST" && c.url.endsWith("/replies"),
      );
      expect(postReplyCall).toBeDefined();
      expect(postReplyCall?.body).toEqual({
        parentId: "priv-parent-c1",
        reply: "Nested reply from CommentReplyPage",
      });
      expect(
        calls.some(
          (c) => c.url.includes("commentprotocol.com") || c.url.includes("/api/comment-protocol"),
        ),
      ).toBe(false);

      mount.unmount();
    });
  });

  describe("H-V3-1: BoardPrizePoolBar isolation for a-rich-mans-news", () => {
    it("NEVER calls cpMoneyFetch for a-rich-mans-news and requires explicit legacyRes.ok", async () => {
      const calledUrls: string[] = [];

      // 1. Legacy returns 500 -> unavailable and zero cpMoneyFetch
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(url);
        return new Response(JSON.stringify({ message: "server error" }), { status: 500 });
      }) as typeof fetch;

      const failedRes = await fetchBoardPrizePoolData({
        categoryKey: "a-rich-mans-news",
        boardTitle: "A Rich Man's News",
        token: "og69-token",
      });
      expect(failedRes.status).toBe("unavailable");
      expect(
        calledUrls.some(
          (u) =>
            u.includes("/api/pools/board/") ||
            u.includes("commentprotocol.com") ||
            u.includes("/api/comment-protocol"),
        ),
      ).toBe(false);

      // 2. Legacy returns 403 -> forbidden, zero cpMoneyFetch
      calledUrls.length = 0;
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(url);
        return new Response(JSON.stringify({ message: "OG69 required" }), { status: 403 });
      }) as typeof fetch;

      const forbiddenRes = await fetchBoardPrizePoolData({
        categoryKey: "a-rich-mans-news",
        boardTitle: "A Rich Man's News",
        token: "non-og69-token",
      });
      expect(forbiddenRes.status).toBe("forbidden");
      expect(
        calledUrls.some(
          (u) =>
            u.includes("/api/pools/board/") ||
            u.includes("commentprotocol.com") ||
            u.includes("/api/comment-protocol"),
        ),
      ).toBe(false);

      // 3. Component renders null when legacyRes is not ok (500)
      calledUrls.length = 0;
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(url);
        return new Response(JSON.stringify({ message: "error" }), { status: 500 });
      }) as typeof fetch;

      const mount = makeMount();
      mount.render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(BoardPrizePoolBar, {
            categoryKey: "a-rich-mans-news",
            boardTitle: "A Rich Man's News",
          }),
        ),
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(mount.container.innerHTML).toBe("");
      expect(
        calledUrls.some(
          (u) =>
            u.includes("/api/pools/board/") ||
            u.includes("commentprotocol.com") ||
            u.includes("/api/comment-protocol"),
        ),
      ).toBe(false);
      mount.unmount();

      // 4. Legacy returns 200 ok with valid pool -> returns legacy pool data, zero cpMoneyFetch
      calledUrls.length = 0;
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(url);
        return new Response(
          JSON.stringify({
            pool: {
              id: "pool-og69",
              categoryKey: "a-rich-mans-news",
              label: "A Rich Man's News",
              pathPrefix: "/a-rich-mans-news",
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
            epochDate: "2026-12-26",
            leaderboard: [],
            recentDonations: [],
            me: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const okRes = await fetchBoardPrizePoolData({
        categoryKey: "a-rich-mans-news",
        boardTitle: "A Rich Man's News",
        token: "og69-token",
      });
      expect(okRes.status).toBe("ok");
      if (okRes.status === "ok") {
        expect(okRes.dataSource).toBe("legacy");
        expect(okRes.data.pool.totalBalanceMicroUsdc).toBe("5000000");
      }
      expect(
        calledUrls.some(
          (u) =>
            u.includes("/api/pools/board/") ||
            u.includes("commentprotocol.com") ||
            u.includes("/api/comment-protocol"),
        ),
      ).toBe(false);
    });
  });

  describe("L-V3-7: ForceIncludeWatchdogBar handleManualIngest unverified warning branch", () => {
    it("does not clear prepared state or show false success banner when ingestVerifiedRecord returns false", async () => {
      // Normalize Node-realm TextEncoder Uint8Array to jsdom-realm Uint8Array for tweetnacl instanceof checks.
      const origEncode = TextEncoder.prototype.encode;
      vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function (
        this: TextEncoder,
        input?: string,
      ) {
        return new Uint8Array(origEncode.call(this, input));
      });

      clearWebDelegatedSession();
      const session = await getOrCreateWebDelegatedSession(
        async () => "privy-test-token",
        "did:privy:test-user",
        {
          baseUrl: "https://www.commentprotocol.com",
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                sessionToken: "watchdog-test-session",
                expiresAt: new Date(Date.now() + 3600_000).toISOString(),
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
        },
      );
      expect(session).not.toBeNull();
      const recordId = "a".repeat(64);
      const target = itemThreadTargetUrl("/crypto", "item-watchdog-ui");
      const targetHash = await computeTargetHashAsync(target.type, target.id);
      const signedComment: CanonicalCommentV1 = await signWebCommentPayload({
        session: session!,
        target,
        body: "Missing comment for manual ingest test",
        client: "topnews-web",
      });

      await recordWatchdogPost({
        id: recordId,
        targetHash,
        pathPrefix: "/crypto",
        itemId: "item-watchdog-ui",
        bodyPreview: signedComment.body,
        postedAt: Date.now() - 60_000,
        signedComment,
      });

      const memoText = JSON.stringify({
        p: "comment-protocol",
        v: 1,
        t: "fc",
        app: TOPNEWS_APP_ID,
        id: recordId,
      });

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/force-include/prepare")) {
          return new Response(
            JSON.stringify({
              kind: "comment",
              memoProgramId: SPL_MEMO_V2_PROGRAM_ID,
              memoText,
              memoBytes: memoText.length,
              inboxAddress: CANONICAL_FORCE_INCLUDE_INBOX,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/force-include/ingest")) {
          // Return numeric ingestedComments (must fail closed, NOT match recordId)
          return new Response(
            JSON.stringify({ ok: true, ingestedComments: 1 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const onIngested = vi.fn();
      const mount = makeMount();
      mount.render(
        React.createElement(ForceIncludeWatchdogBar, {
          pathPrefix: "/crypto",
          itemId: "item-watchdog-ui",
          loadedComments: [],
          threadLoaded: true,
          filterIsAll: true,
          onIngested,
        }),
      );

      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });

      const forceBtn = Array.from(mount.container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Force-Include on Solana"),
      );
      expect(forceBtn).toBeDefined();

      await act(async () => {
        forceBtn!.click();
        await new Promise((r) => setTimeout(r, 40));
      });

      const txInput = mount.container.querySelector("input[type='text']") as HTMLInputElement | null;
      expect(txInput).not.toBeNull();
      const validTxSig = "5".repeat(88);
      await act(async () => {
        setInputValue(txInput!, validTxSig);
      });

      const ingestBtn = Array.from(mount.container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Ingest TX",
      );
      expect(ingestBtn).toBeDefined();
      await act(async () => {
        ingestBtn!.click();
        await new Promise((r) => setTimeout(r, 40));
      });

      // Must NOT show false success banner and must keep prepared panel + local watchdog backup
      expect(mount.container.textContent).not.toContain("✓ Force-included on Solana L1");
      expect(mount.container.textContent).toContain("has not confirmed this comment ID yet");
      expect(mount.container.querySelector("input[type='text']")).not.toBeNull();
      const remaining = await loadWatchdogPosts();
      expect(remaining.some((r) => r.id === recordId)).toBe(true);
      expect(onIngested).toHaveBeenCalledTimes(1);

      mount.unmount();
    });
  });
});
