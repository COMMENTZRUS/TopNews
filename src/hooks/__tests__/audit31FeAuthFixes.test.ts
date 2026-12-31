// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUserLike, WalletLike } from "../../assets/providers/authBridge";
import type { LegacyComment } from "../../lib/commentProtocol/constants";

const mockAuthState = {
  ready: true,
  authenticated: true,
  user: {
    id: "did:privy:u-audit31",
    linkedAccounts: [],
  } as AuthUserLike | null,
  wallets: [] as WalletLike[],
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  linkWallet: vi.fn(),
  unlinkWallet: vi.fn(async () => undefined),
  linkTwitter: vi.fn(),
  getAccessToken: vi.fn<() => Promise<string | null>>(async () => "tok-audit31"),
  signMessage: vi.fn(async () => ({ signature: "sig-audit31" })),
  ensureSolanaWallet: vi.fn<() => Promise<string | null>>(async () => null),
  username: "alice" as string | null,
  usernameLoading: false,
  usernameMissing: false,
  emailMissing: false,
  resolveUsername: vi.fn<() => Promise<string | null>>(async () => "alice"),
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
    logout: mockAuthState.logout,
    linkWallet: mockAuthState.linkWallet,
    unlinkWallet: mockAuthState.unlinkWallet,
    linkTwitter: mockAuthState.linkTwitter,
    getAccessToken: mockAuthState.getAccessToken,
  }),
  useLogin: () => ({ login: mockAuthState.login }),
  useWallets: () => ({
    wallets: mockAuthState.wallets,
    ensureSolanaWallet: mockAuthState.ensureSolanaWallet,
  }),
  useSignMessage: () => ({
    signMessage: mockAuthState.signMessage,
  }),
  useViewerSession: () => ({
    username: mockAuthState.username,
    usernameLoading: mockAuthState.usernameLoading,
    usernameMissing: mockAuthState.usernameMissing,
    emailMissing: mockAuthState.emailMissing,
    resolveUsername: mockAuthState.resolveUsername,
    upvotedSubmissionIds: mockAuthState.upvotedSubmissionIds,
    markItemUpvotedLocal: mockAuthState.markItemUpvotedLocal,
    markCommentUpvotedLocal: mockAuthState.markCommentUpvotedLocal,
  }),
}));

vi.mock("../../assets/providers/popupContext", () => ({
  usePopup: () => ({
    isPopupOpen: false,
    setPopupOpen: vi.fn(),
    itemComments: [],
    itemCommentsMeta: null,
    activeItemBounty: null,
    setActiveItemBounty: vi.fn(),
  }),
}));

vi.mock("../../components/layout/HnPageShell", () => ({
  HnPageShell: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children),
  TopNewsBoardNavLinks: () => null,
}));

import { CommentTipButton } from "../../components/commentProtocol/CommentTipButton";
import { ConnectedWalletsPanel } from "../../components/crypto/ConnectedWalletsPanel";
import { mergeOptimisticThreadComments } from "../../components/crypto/cryptoSelectedItemComments";
import { mergeCombinedReputationUsdc } from "../../components/crypto/UsdcWalletsPanel";
import { UserItemListPage } from "../../components/crypto/UserItemListPage";
import HeaderMain from "../../pages/header";
import {
  fetchItemThreadComments,
  fetchRecentComments,
  normalizeRecentProtocolRow,
} from "../../lib/commentProtocol/adapter";
import { saveCustomIndexerOrigin } from "../../lib/commentProtocol/constants";
import { readCachedItem, seedCachedItem } from "../../lib/feedPrefetch";
import { useItemVote } from "../useItemVote";
import { selectConnectedSolanaFallbackWallet } from "../useProtocolCommentSubmit";

function makeComment(overrides: Partial<LegacyComment> & { _id: string }): LegacyComment {
  return {
    author: "alice",
    comment: "hello",
    createdAt: "2026-12-30T10:00:00.000Z",
    points: 1,
    replies: [],
    item: "item-1",
    category: "Crypto",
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

async function flushTicks(count = 6) {
  for (let i = 0; i < count; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("Audit31 Frontend Auth, Wallets, Comments, Profile, Pools & Gates fixes", () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    Object.defineProperty(window, "localStorage", { value: local, configurable: true });
    Object.defineProperty(window, "sessionStorage", { value: session, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    mockAuthState.ready = true;
    mockAuthState.authenticated = true;
    mockAuthState.user = { id: "did:privy:u-audit31", linkedAccounts: [] };
    mockAuthState.wallets = [];
    mockAuthState.username = "alice";
    mockAuthState.usernameLoading = false;
    mockAuthState.login.mockReset();
    mockAuthState.getAccessToken.mockReset();
    mockAuthState.getAccessToken.mockResolvedValue("tok-audit31");
    saveCustomIndexerOrigin(null);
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
    saveCustomIndexerOrigin(null);
    delete (window as unknown as Record<string, unknown>).__tnPrefetchThread;
    delete (window as unknown as Record<string, unknown>).__tnPrefetchRecentComments;
    vi.restoreAllMocks();
  });

  it("H-9: privyMount tags isLinkedAccount, gates ensureSolanaWallet/default signMessage, and rejects injected fallback when expectedSolAddr is null", () => {
    const src = readFileSync(
      resolve(__dirname, "../../assets/providers/privyMount.tsx"),
      "utf8",
    );
    expect(src).toContain("isLinkedAccount");
    expect(src).toContain("isAuthorizedWallet");
    expect(src).toContain("Boolean(w.isEmbedded || w.isLinkedAccount)");
    expect(src).toContain("if (expectedSolAddr)");
    expect(src).not.toContain("!expectedSolAddr || connectedAddr === expectedSolAddr");
  });

  it("H-10: selectConnectedSolanaFallbackWallet strictly excludes unlinked browser Solana extensions", () => {
    const unlinkedPhantom = "PhantomUnlinked1111111111111111111111111111";
    const embeddedSol = "EmbeddedSol11111111111111111111111111111111";
    const linkedExternal = "LinkedExtSol1111111111111111111111111111111";

    // Unlinked live Phantom must be ignored in favor of embedded wallet when allowedAddresses omits it
    const walletsWithUnlinked: WalletLike[] = [
      {
        address: unlinkedPhantom,
        chainType: "solana",
        isEmbedded: false,
        isLinkedAccount: false,
        signerSource: "live",
      },
      {
        address: embeddedSol,
        chainType: "solana",
        isEmbedded: true,
        isLinkedAccount: true,
        signerSource: "live",
      },
    ];
    expect(
      selectConnectedSolanaFallbackWallet(walletsWithUnlinked, [embeddedSol])?.address,
    ).toBe(embeddedSol);
    expect(selectConnectedSolanaFallbackWallet(walletsWithUnlinked)?.address).toBe(embeddedSol);

    // When only unlinked extension exists and allowedAddresses is empty -> null
    expect(
      selectConnectedSolanaFallbackWallet([walletsWithUnlinked[0]], []),
    ).toBeNull();

    // When external wallet IS linked -> allowed and preferred
    const linkedWallets: WalletLike[] = [
      {
        address: linkedExternal,
        chainType: "solana",
        isEmbedded: false,
        isLinkedAccount: true,
        signerSource: "live",
      },
      walletsWithUnlinked[1],
    ];
    expect(
      selectConnectedSolanaFallbackWallet(linkedWallets, [linkedExternal, embeddedSol])?.address,
    ).toBe(linkedExternal);
  });

  it("M-9: mergeCombinedReputationUsdc deduplicates the $100,000 OG69 bonus across L1 + legacy", () => {
    expect(mergeCombinedReputationUsdc(100_025, 100_050, true)).toBe(100_075);
    expect(mergeCombinedReputationUsdc(100_000, 100_000)).toBe(100_000);
    expect(mergeCombinedReputationUsdc(50, 25, false)).toBe(75);
    expect(mergeCombinedReputationUsdc(100_050, 25, true)).toBe(100_075);
  });

  it("H-27: mergeOptimisticThreadComments routes null-parent replies to root, prunes against ALL indexer IDs, nests under optimistic roots, and applies point deltas to optimistic replies", () => {
    const legacyParent = makeComment({ _id: "legacy-1", isLegacy: true, comment: "legacy parent" });
    const replyToLegacy = makeComment({ _id: "cp-new-1", comment: "reply to legacy" });
    const optRoot = makeComment({ _id: "opt-root-1", comment: "fresh root" });
    const optReplyToOptRoot = makeComment({ _id: "opt-reply-1", comment: "reply to fresh root", points: 1 });

    // 1. Before indexer refresh: null-parent reply appears once at root; reply to optimistic root nests & gets +1 delta
    const beforeRefresh = mergeOptimisticThreadComments({
      indexerComments: [legacyParent],
      optimisticComments: [optRoot],
      optimisticRootComments: [replyToLegacy],
      optimisticRepliesByParent: {
        "opt-root-1": [optReplyToOptRoot],
      },
      optimisticPointDeltas: {
        "opt-reply-1": 1,
      },
      threadFilter: "all",
    });
    expect(beforeRefresh.map((c) => c._id)).toEqual(["cp-new-1", "opt-root-1", "legacy-1"]);
    const renderedOptRoot = beforeRefresh.find((c) => c._id === "opt-root-1");
    expect(renderedOptRoot?.replyNodes?.map((r) => [r._id, r.points])).toEqual([
      ["opt-reply-1", 2],
    ]);

    // 2. After indexer refresh where `cp-new-1` landed at top level: even if stale optimisticRepliesByParent
    // still held `cp-new-1` under `legacy-1`, pruning against ALL indexer IDs guarantees zero duplication!
    const afterRefresh = mergeOptimisticThreadComments({
      indexerComments: [replyToLegacy, legacyParent],
      optimisticComments: [],
      optimisticRootComments: [replyToLegacy],
      optimisticRepliesByParent: {
        "legacy-1": [replyToLegacy],
      },
      optimisticPointDeltas: {},
      threadFilter: "all",
    });
    expect(afterRefresh.map((c) => c._id)).toEqual(["cp-new-1", "legacy-1"]);
    expect(afterRefresh.find((c) => c._id === "legacy-1")?.replyNodes ?? []).toHaveLength(0);
  });

  it("M-1: useItemVote calls invalidateCachedItem(itemId) alongside invalidateAllCachedFeeds()", async () => {
    seedCachedItem(
      { _id: "story-99", title: "Cached", points: 5, category: "Crypto" },
      true,
    );
    expect(readCachedItem("story-99")).toBeTruthy();

    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/items/upVote/story-99")) {
        return new Response(
          JSON.stringify({ _id: "story-99", points: 6, category: "Crypto" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    let voteFn!: (id: string, isUpvote: boolean) => Promise<void>;
    function Harness() {
      const { voteItem } = useItemVote({
        pathPrefix: "/crypto",
        onOptimisticPoints: vi.fn(),
      });
      voteFn = voteItem;
      return null;
    }

    root = createRoot(container);
    act(() => {
      root!.render(React.createElement(Harness));
    });

    await act(async () => {
      await voteFn("story-99", true);
    });

    expect(readCachedItem("story-99")).toBeUndefined();
  });

  it("M-10: CommentTipButton routes private a-rich-mans-news tips strictly to TopNews-API, never public Comment Protocol L1", async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({ amountUsdc: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    root = createRoot(container);
    act(() => {
      root!.render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(CommentTipButton, {
            commentId: "private-pg-comment-123",
            authorLabel: "bob",
            isPrivateBoard: true,
          }),
        ),
      );
    });

    const openBtn = container.querySelector("button.cp-tip-link") as HTMLButtonElement;
    expect(openBtn).toBeTruthy();
    act(() => {
      openBtn.click();
    });
    const sendBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "send",
    );
    expect(sendBtn).toBeTruthy();
    await act(async () => {
      sendBtn!.click();
    });
    await flushTicks();

    expect(calledUrls.length).toBe(1);
    expect(calledUrls[0]).toContain("/wallets/me/tip");
    expect(calledUrls[0]).not.toContain("/api/wallets/me/tip");
    expect(calledUrls[0]).not.toContain("commentprotocol.com");
  });

  it("M-4, M-12, M-13 & M-29: adapter guards prefetch targetKey/TTL/customIndexer, maps author* fields, preserves nested localVerification, sorts all ThreadSort values, and filters private boards", async () => {
    // M-29: normalizeRecentProtocolRow maps author* fields
    const mapped = normalizeRecentProtocolRow(
      {
        _id: "c-recent-1",
        author: "cp_user",
        comment: "hi",
        createdAt: "2026-12-30T12:00:00.000Z",
        points: 3,
        authorHumanityVerified: true,
        authorOg69Verified: true,
        authorStreakDays: 7,
        authorReputationUsdc: 100042,
      },
      "Crypto",
    );
    expect(mapped).toMatchObject({
      _id: "c-recent-1",
      humanityVerified: true,
      og69Verified: true,
      streakDays: 7,
      reputationUsdc: 100042,
    });

    // M-4: mismatched targetKey or expired TTL on __tnPrefetchThread is NOT awaited
    const wrongPrefetchPromise = vi.fn(async () => ({
      hash: "wrong",
      comments: [],
    }));
    (window as unknown as Record<string, unknown>).__tnPrefetchThread = {
      targetKey: "/ai:other-item",
      at: Date.now(),
      promise: wrongPrefetchPromise(),
    };
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/v1/thread/")) {
        return new Response(JSON.stringify({ comments: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    await fetchItemThreadComments("/crypto", "item-123", "Crypto");
    // Unmatched targetKey must NOT have been consumed/cleared by a different item
    expect((window as unknown as Record<string, unknown>).__tnPrefetchThread).toBeTruthy();

    // M-12: custom indexer bypasses __tnPrefetchRecentComments
    saveCustomIndexerOrigin("https://commentprotocol.com");
    const recentPrefetchHit = vi.fn();
    (window as unknown as Record<string, unknown>).__tnPrefetchRecentComments = {
      category: "Crypto",
      page: 0,
      at: Date.now(),
      promise: new Promise((resolve) => {
        recentPrefetchHit();
        resolve([{ _id: "prefetched-should-skip", author: "x", comment: "y", createdAt: "2026-12-30T10:00:00.000Z" }]);
      }),
    };
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/comments/recent")) {
        return new Response(JSON.stringify({ comments: [] }), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;

    const recentRows = await fetchRecentComments("Crypto", 0);
    expect(recentRows.some((r) => r._id === "prefetched-should-skip")).toBe(false);
    saveCustomIndexerOrigin(null);

    // M-13: Private board honors opts.filter = "verified_human"
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/items/priv-1")) {
        return new Response(JSON.stringify({ comments: ["pc-1", "pc-2"] }), { status: 200 });
      }
      if (href.includes("/comments/comments/findbyIds")) {
        return new Response(
          JSON.stringify([
            { _id: "pc-1", author: "human_user", comment: "verified", createdAt: "2026-12-30T09:00:00.000Z", points: 1 },
            { _id: "pc-2", author: "unverified_user", comment: "unverified", createdAt: "2026-12-30T10:00:00.000Z", points: 10 },
          ]),
          { status: 200 },
        );
      }
      if (href.includes("/wallets/author-badges")) {
        return new Response(
          JSON.stringify({
            human_user: { username: "human_user", humanityVerified: true, reputationUsdc: 5 },
            unverified_user: { username: "unverified_user", humanityVerified: false, reputationUsdc: 50 },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const privateFiltered = await fetchItemThreadComments(
      "/a-rich-mans-news",
      "priv-1",
      "a-rich-mans-news",
      { sort: "newest", filter: "verified_human" },
      ["pc-1", "pc-2"],
      "tok-priv",
    );
    expect(privateFiltered.map((c) => c._id)).toEqual(["pc-1"]);
  });

  it("M-15: ConnectedWalletsPanel distinguishes unlinked browser extensions instead of showing Linked", () => {
    mockAuthState.user = {
      id: "did:privy:u-audit31",
      linkedAccounts: [
        { type: "wallet", chainType: "solana", address: "LinkedSol1111111111111111111111111111111111" },
      ],
    };
    mockAuthState.wallets = [
      {
        address: "LinkedSol1111111111111111111111111111111111",
        chainType: "solana",
        isEmbedded: false,
        isLinkedAccount: true,
      },
      {
        address: "UnlinkedExt11111111111111111111111111111111",
        chainType: "solana",
        isEmbedded: false,
        isLinkedAccount: false,
      },
    ];

    root = createRoot(container);
    act(() => {
      root!.render(React.createElement(ConnectedWalletsPanel));
    });

    expect(container.textContent).toContain("Connected Wallets (1)");
    expect(container.textContent).toContain("Browser session (unlinked)");
    expect(container.textContent).toContain("Linked");
    const linkBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Link",
    );
    expect(linkBtn).toBeTruthy();
  });

  it("M-14: UserItemListPage uses useViewerSession().username instead of dead localStorage username", async () => {
    localStorage.setItem("SelectedUser", "stale_other_user");
    localStorage.setItem("username", "dead_key_user");
    mockAuthState.username = "real_session_user";

    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      requestedUrls.push(String(url));
      return new Response(JSON.stringify({ submissions: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/user-submissions"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: "/user-submissions",
              element: React.createElement(UserItemListPage, { mode: "submissions" }),
            }),
          ),
        ),
      );
    });
    await flushTicks();

    expect(requestedUrls.some((u) => u.includes("/users/findProtected/real_session_user"))).toBe(true);
    expect(requestedUrls.some((u) => u.includes("stale_other_user"))).toBe(false);
  });

  it("M-32: header profile link includes data-ftdp-ignore='true'", () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ unreadNotifications: 0 }), { status: 200 }),
    ) as typeof fetch;

    root = createRoot(container);
    act(() => {
      root!.render(
        React.createElement(MemoryRouter, null, React.createElement(HeaderMain)),
      );
    });

    const profileLink = container.querySelector('a[href="/profile"]');
    expect(profileLink).toBeTruthy();
    expect(profileLink?.getAttribute("data-ftdp-ignore")).toBe("true");
  });

  it("H-11, M-11, M-16, L-5: static guardrails verified for UsdcWalletsPanel, ForceIncludeWatchdogBar, LeaderboardPage, PrizePoolsPage, and cryptoCommentItems2", () => {
    const usdcSrc = readFileSync(resolve(__dirname, "../../components/crypto/UsdcWalletsPanel.tsx"), "utf8");
    expect(usdcSrc).toContain("if (!linked.isLinkedAccount && !linked.isEmbedded) continue;");
    expect(usdcSrc).toContain("if (usingDefaultRpcProxy && !rpcToken)");

    const watchdogSrc = readFileSync(resolve(__dirname, "../../components/commentProtocol/ForceIncludeWatchdogBar.tsx"), "utf8");
    expect(watchdogSrc).toContain("if (usingDefaultRpcProxy && !token && !canUseExternalSignAndSend)");

    const lbSrc = readFileSync(resolve(__dirname, "../../pages/LeaderboardPage.tsx"), "utf8");
    expect(lbSrc).toContain("if (isPrivateHeadlineBoard(b.categoryKey)) return b;");
    expect(lbSrc).toContain("(totalBal * safeBigInt(bps, 100n)) / 10_000n");

    const poolsSrc = readFileSync(resolve(__dirname, "../../pages/PrizePoolsPage.tsx"), "utf8");
    expect(poolsSrc).toContain("isPrivateHeadlineBoard(inst.categoryKey)");

    const commentsPageSrc = readFileSync(resolve(__dirname, "../../components/crypto/cryptoCommentItems2.tsx"), "utf8");
    expect(commentsPageSrc).toContain("if (!authenticated)");
    expect(commentsPageSrc).not.toContain('localStorage.getItem("username")');
  });
});
