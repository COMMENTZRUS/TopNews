// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWatchdogPosts,
  clearWebDelegatedSession,
  loadWatchdogPosts,
} from "@commentzrus/protocol-sdk/browser";
import {
  clearHeadlineProtocolCache,
  fetchSingleComment,
  getHeadlineProtocolCacheSize,
  MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES,
  postHeadlineComment,
  voteHeadlineComment,
} from "../adapter";
import {
  isGatedRichMansCategoryOrPath,
  isGatedRichMansComment,
  protocolNodeToLegacyComment,
  type EarnedEmojiBadge,
  type LegacyComment,
  type ProtocolCommentNode,
} from "../constants";
import {
  CommenterEmojiBadges,
  filterAndCapCommenterBadges,
  MAX_INLINE_COMMENT_BADGES,
} from "../../../components/commentProtocol/CommenterEmojiBadges";
import { CommentHeader } from "../../../components/commentProtocol/CommentHeader";
import { selectConnectedSolanaFallbackWallet } from "../../../hooks/useProtocolCommentSubmit";
import type { WalletLike } from "../../../assets/providers/authBridge";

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

function ensureWebStorage(): void {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const win = { localStorage: local, sessionStorage: session };
  Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
}

function makeBadge(id: string, emoji: string, name: string): EarnedEmojiBadge {
  return { id, emoji, name };
}

describe("Audit26 Core Frontend Security & Integrity Fixes", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    ensureWebStorage();
    clearWebDelegatedSession();
    clearHeadlineProtocolCache();
    clearWatchdogPosts();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearHeadlineProtocolCache();
    vi.restoreAllMocks();
  });

  describe("C-1: Block private OG69 (a-rich-mans-news) headline & vote leakage", () => {
    it("matches a-rich-mans-news case-insensitively across category and path", () => {
      expect(isGatedRichMansCategoryOrPath("a-rich-mans-news", "/crypto")).toBe(true);
      expect(isGatedRichMansCategoryOrPath("A-RICH-MANS-NEWS", "/crypto")).toBe(true);
      expect(isGatedRichMansCategoryOrPath("Crypto", "/a-rich-mans-news")).toBe(true);
      expect(isGatedRichMansCategoryOrPath("Crypto", "/A-Rich-Mans-News/item/123")).toBe(true);
      expect(isGatedRichMansCategoryOrPath("Crypto", "/crypto")).toBe(false);
    });

    it("refuses to publish or vote on a-rich-mans-news headlines with zero network calls", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const postRes1 = await postHeadlineComment({
        itemId: "secret-item-1",
        pathPrefix: "/a-rich-mans-news",
        categoryKey: "a-rich-mans-news",
        title: "Private OG69 Alpha",
        ownerId: "did:privy:og69-user",
        accessToken: "token-123",
      });
      const postRes2 = await postHeadlineComment({
        itemId: "secret-item-2",
        pathPrefix: "/crypto",
        categoryKey: "A-RICH-MANS-NEWS",
        title: "Private OG69 Case Variant",
        ownerId: "did:privy:og69-user",
        accessToken: "token-123",
      });
      expect(postRes1).toBeNull();
      expect(postRes2).toBeNull();

      await voteHeadlineComment({
        itemId: "secret-item-1",
        pathPrefix: "/a-rich-mans-news",
        isUpvote: true,
        accessToken: "token-123",
        ownerId: "did:privy:og69-user",
        protocolCommentId: "a".repeat(64),
        protocolCommentCid: "bafysecretcid1234567890",
      });
      await voteHeadlineComment({
        itemId: "secret-item-2",
        pathPrefix: "/crypto",
        categoryKey: "A-Rich-Mans-News",
        isUpvote: true,
        accessToken: "token-123",
        ownerId: "did:privy:og69-user",
        protocolCommentId: "b".repeat(64),
        protocolCommentCid: "bafysecretcid0987654321",
      });

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("C-2 + L-2: Server-attested headline anchoring, zero blind thread-scan fallback & bounded cache", () => {
    it("registers (id, cid) via POST /items/:id/protocol-anchor, skips watchdog, and allows subsequent attested votes", async () => {
      const postedId = "a".repeat(64);
      const postedCid = "bafyanchoredheadlinecid12345";
      const anchorCalls: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
      const voteCalls: string[] = [];
      const threadCalls: string[] = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = init?.headers as Record<string, string> | undefined;
        const bodyJson = typeof init?.body === "string" ? JSON.parse(init.body) : {};

        if (url.includes("/api/v1/extension/session")) {
          return new Response(
            JSON.stringify({
              sessionToken: "delegated-headline-session-tok",
              expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/comments")) {
          expect(bodyJson?.comment?.app_context?.authorUsername).toBe("satoshi");
          return new Response(
            JSON.stringify({
              id: postedId,
              cid: postedCid,
              targetHash: bodyJson?.comment?.target_hash,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/items/story-101/protocol-anchor")) {
          anchorCalls.push({
            url,
            auth: headers?.Authorization || "",
            body: bodyJson,
          });
          return new Response(
            JSON.stringify({
              id: "story-101",
              protocolCommentId: postedId,
              protocolCommentCid: postedCid,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes(`/api/v1/comment/${postedId}/vote`)) {
          voteCalls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes("/api/v1/thread/")) {
          threadCalls.push(url);
          return new Response(JSON.stringify({ comments: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const posted = await postHeadlineComment({
        itemId: "story-101",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        title: "Bitcoin hits new milestone",
        url: "https://example.com/btc",
        authorLabel: "satoshi",
        ownerId: "did:privy:satoshi",
        accessToken: "privy-tok-1",
      });

      expect(posted?.id).toBe(postedId);
      expect(posted?.cid).toBe(postedCid);
      expect(anchorCalls).toHaveLength(1);
      expect(anchorCalls[0].auth).toBe("Bearer privy-tok-1");
      expect(anchorCalls[0].body).toEqual({
        protocolCommentId: postedId,
        protocolCommentCid: postedCid,
      });

      // L-2: Headline posts must never create orphaned discussion-thread watchdog records
      expect(await loadWatchdogPosts()).toEqual([]);
      expect(getHeadlineProtocolCacheSize()).toBe(1);

      // Voting immediately without explicit anchor uses the locally anchored cache entry
      await voteHeadlineComment({
        itemId: "story-101",
        pathPrefix: "/crypto",
        isUpvote: true,
        accessToken: "privy-tok-1",
        ownerId: "did:privy:satoshi",
      });
      expect(voteCalls).toHaveLength(1);
      expect(threadCalls).toHaveLength(0);
    });

    it("never falls back to client.fetchThread when server-attested anchor is missing and never caches unanchored posts", async () => {
      const fetchCalls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        fetchCalls.push(url);
        if (url.includes("/api/v1/extension/session")) {
          return new Response(
            JSON.stringify({
              sessionToken: "delegated-tok-unanchored",
              expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/comments")) {
          return new Response(
            JSON.stringify({
              id: "c".repeat(64),
              cid: "bafyunanchoredcid1234567",
              targetHash: "d".repeat(64),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/protocol-anchor")) {
          return new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      // 1. Unattested vote on an unknown headline: must make ZERO network requests (no fetchThread!)
      await voteHeadlineComment({
        itemId: "legacy-unanchored-item",
        pathPrefix: "/crypto",
        isUpvote: true,
        accessToken: "privy-tok-2",
        ownerId: "did:privy:voter-2",
      });
      expect(fetchCalls).toHaveLength(0);
      expect(getHeadlineProtocolCacheSize()).toBe(0);

      // 2. Post whose /protocol-anchor fails must NOT populate headlineProtocolCache
      await postHeadlineComment({
        itemId: "rejected-anchor-item",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        title: "Anchor rejected",
        ownerId: "did:privy:voter-2",
        accessToken: "privy-tok-2",
      });
      expect(getHeadlineProtocolCacheSize()).toBe(0);

      const callsBeforeVote = fetchCalls.length;
      await voteHeadlineComment({
        itemId: "rejected-anchor-item",
        pathPrefix: "/crypto",
        isUpvote: true,
        accessToken: "privy-tok-2",
        ownerId: "did:privy:voter-2",
      });
      expect(fetchCalls.length).toBe(callsBeforeVote);
      expect(fetchCalls.some((u) => u.includes("/api/v1/thread/"))).toBe(false);
    });

    it("caps headlineProtocolCache at MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES (500)", async () => {
      globalThis.fetch = vi.fn(
        async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      ) as typeof fetch;

      for (let i = 0; i < MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES + 25; i++) {
        await voteHeadlineComment({
          itemId: `item-${i}`,
          pathPrefix: "/crypto",
          isUpvote: true,
          accessToken: "privy-tok-cap",
          protocolCommentId: i.toString(16).padStart(64, "0"),
          protocolCommentCid: `bafycapcid${String(i).padStart(12, "0")}`,
        });
      }

      expect(getHeadlineProtocolCacheSize()).toBe(MAX_HEADLINE_PROTOCOL_CACHE_ENTRIES);
    });
  });

  describe("H-18 + M-6: Canonical node.targetId precedence and OG69 comment detection", () => {
    it("prefers canonical node.targetId over spoofed itemId and ignores stale localStorage selectedItem", async () => {
      localStorage.setItem("selectedItem", "stale-localstorage-story");

      const node: ProtocolCommentNode = {
        id: "proto_h18_comment",
        authorWallet: "So11111111111111111111111111111111111111112",
        authorUsername: "alice",
        parentId: null,
        body: "Canonical comment",
        cid: "bafyh18canonicalcid1234",
        targetId: "https://topnews.network/crypto/item/canonical-story-777",
        score: 3,
        upvotes: 3,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: "2026-12-26T00:00:00.000Z",
        replies: [],
      };

      // Direct mapping: canonical targetId beats passed query itemId
      const mapped = protocolNodeToLegacyComment(node, "Crypto", "spoofed-query-item");
      expect(mapped.item).toBe("canonical-story-777");
      expect(mapped.targetId).toBe(node.targetId);

      // fetchSingleComment: canonical targetId wins over ?item= and localStorage
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/comment/proto_h18_comment")) {
          return new Response(JSON.stringify(node), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/v1/comment/proto_h18_no_target")) {
          return new Response(
            JSON.stringify({ ...node, id: "proto_h18_no_target", targetId: undefined }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const fetched = await fetchSingleComment("proto_h18_comment", {
        category: "Crypto",
        itemId: "spoofed-query-item",
      });
      expect(fetched?.item).toBe("canonical-story-777");

      // Protocol comment lacking targetId must NOT absorb stale localStorage("selectedItem")
      const fetchedNoTarget = await fetchSingleComment("proto_h18_no_target", {
        category: "Crypto",
      });
      expect(fetchedNoTarget?.item).toBe("");
    });

    it("identifies a-rich-mans-news comments via category, categoryTag, or targetId for CommentReplyPage gating", () => {
      const og69ByTargetNode: ProtocolCommentNode = {
        id: "proto_og69_1",
        authorWallet: "So11111111111111111111111111111111111111112",
        authorUsername: "whale",
        parentId: null,
        body: "Private OG69 reply",
        cid: "bafyog69cid1234567890",
        targetId: "https://topnews.network/a-rich-mans-news/item/og69-story-9",
        score: 1,
        upvotes: 1,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: "2026-12-26T00:00:00.000Z",
        replies: [],
      };
      const mapped = protocolNodeToLegacyComment(og69ByTargetNode, "Crypto");
      expect(mapped.category).toBe("a-rich-mans-news");
      expect(isGatedRichMansComment(mapped)).toBe(true);
      expect(isGatedRichMansComment({ category: "A-Rich-Mans-News" })).toBe(true);
      expect(
        isGatedRichMansComment({
          category: "Crypto",
          targetId: "https://topnews.network/a-rich-mans-news/item/1",
        }),
      ).toBe(true);
      expect(
        isGatedRichMansComment({
          category: "Crypto",
          targetId: "https://topnews.network/crypto/item/1",
        }),
      ).toBe(false);
    });
  });

  describe("L-3: Live vs disconnected linked Solana wallet selection", () => {
    it("prefers a live embedded wallet over a disconnected linked external wallet even when signTransaction is attached", () => {
      const fakeSignTx = async (tx: import("@solana/web3.js").Transaction) => tx;
      const wallets: WalletLike[] = [
        {
          address: "PhantomLinked1111111111111111111111111111111",
          chainType: "solana",
          walletClientType: "phantom",
          isEmbedded: false,
          signerSource: "linked",
          signTransaction: fakeSignTx,
        },
        {
          address: "EmbeddedLive11111111111111111111111111111111",
          chainType: "solana",
          walletClientType: "privy",
          isEmbedded: true,
          signerSource: "live",
          signTransaction: fakeSignTx,
        },
      ];
      const selected = selectConnectedSolanaFallbackWallet(wallets);
      expect(selected?.address).toBe("EmbeddedLive11111111111111111111111111111111");
      expect(selected?.signerSource).toBe("live");
    });

    it("selects a live connected external wallet when signerSource is live", () => {
      const fakeSignTx = async (tx: import("@solana/web3.js").Transaction) => tx;
      const wallets: WalletLike[] = [
        {
          address: "PhantomLive111111111111111111111111111111111",
          chainType: "solana",
          walletClientType: "phantom",
          isEmbedded: false,
          signerSource: "live",
          signTransaction: fakeSignTx,
        },
        {
          address: "EmbeddedLive11111111111111111111111111111111",
          chainType: "solana",
          walletClientType: "privy",
          isEmbedded: true,
          signerSource: "live",
          signTransaction: fakeSignTx,
        },
      ];
      const selected = selectConnectedSolanaFallbackWallet(wallets);
      expect(selected?.address).toBe("PhantomLive111111111111111111111111111111111");
    });
  });

  describe("L-5: Deduplicate & cap inline comment emoji badges", () => {
    it("excludes dedicated header pill badges and caps remaining inline badges to 6 with overflow count", () => {
      const badges: EarnedEmojiBadge[] = [
        makeBadge("verified_human", "🖐️", "Humanity Verified"),
        makeBadge("humanity_verified", "🖐️", "Humanity Alias"),
        makeBadge("og69_holder", "👑", "OG69 Holder"),
        makeBadge("streak_7", "🔥", "7-Day Streak"),
        makeBadge("streak_30", "🌋", "30-Day Streak"),
        makeBadge("gitcoin_passport", "🪪", "Gitcoin Passport"),
        makeBadge("comments_100", "💯", "100 Comments"),
        makeBadge("karma_500", "🌟", "500 Karma"),
        makeBadge("rep_100", "💰", "$100 Reputation"),
        makeBadge("bounty_winner", "🎯", "Bounty Winner"),
        makeBadge("pool_earner", "🏅", "Pool Earner"),
        makeBadge("viral_story", "🚀", "Viral Story"),
        makeBadge("hub_explorer", "🧭", "Hub Explorer"),
      ];

      const res = filterAndCapCommenterBadges(badges, {
        excludeHumanityBadge: true,
        excludeOg69Badge: true,
        excludeStreakBadges: true,
      });

      expect(MAX_INLINE_COMMENT_BADGES).toBe(6);
      expect(res.visible.map((b) => b.id)).toEqual([
        "gitcoin_passport",
        "comments_100",
        "karma_500",
        "rep_100",
        "bounty_winner",
        "pool_earner",
      ]);
      expect(res.overflowCount).toBe(2);
      expect(res.totalFilteredCount).toBe(8);
    });

    it("renders zero duplicate icons in CommentHeader and renders +N link to /user/<username>", () => {
      const badges: EarnedEmojiBadge[] = [
        makeBadge("verified_human", "🖐️", "Humanity Verified"),
        makeBadge("og69_holder", "👑", "OG69 Holder"),
        makeBadge("streak_7", "🔥", "7-Day Streak"),
        makeBadge("gitcoin_passport", "🪪", "Gitcoin Passport"),
        makeBadge("comments_100", "💯", "100 Comments"),
        makeBadge("karma_500", "🌟", "500 Karma"),
        makeBadge("rep_100", "💰", "$100 Reputation"),
        makeBadge("bounty_winner", "🎯", "Bounty Winner"),
        makeBadge("pool_earner", "🏅", "Pool Earner"),
        makeBadge("viral_story", "🚀", "Viral Story"),
      ];

      const comment: LegacyComment = {
        _id: "proto_badge_header_1",
        author: "alice_badges",
        comment: "Hello world",
        createdAt: "2026-12-26T00:00:00.000Z",
        points: 10,
        replies: [],
        item: "story-1",
        category: "Crypto",
        og69Verified: true,
        humanityVerified: true,
        streakDays: 9,
        authorBadges: badges,
      };

      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(CommentHeader, {
            comment,
            isUpvoted: false,
            onVote: () => {},
          }),
        ),
      );

      // Dedicated pills render once each, never duplicated in the inline emoji strip
      expect(html).toContain("[OG69]");
      expect(html).toContain("🔥 9d");
      expect(html).toContain("🖐️ Humanity");
      expect(html.match(/👑/g) ?? []).toHaveLength(0);
      expect(html.match(/🖐️/g) ?? []).toHaveLength(1);
      expect(html.match(/🔥/g) ?? []).toHaveLength(1);

      // 7 non-excluded badges -> 6 visible inline + "+1" linking to /user/alice_badges
      expect(html).toContain("+1");
      expect(html).toContain('href="/user/alice_badges"');

      // Direct CommenterEmojiBadges render when streak badge is NOT excluded preserves streak_7
      const stripHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(CommenterEmojiBadges, {
            badges: [makeBadge("streak_7", "🔥", "7-Day Streak")],
            username: "bob",
            excludeStreakBadges: false,
          }),
        ),
      );
      expect(stripHtml).toContain("🔥");
    });
  });

  describe("L-1 + M-30 + L-13: Header mobile CSS, CI action SHA pins & package.json overrides", () => {
    it("preserves the classic single-row mobile header without flex split or profile truncation in public/news.css", () => {
      const css = readFileSync(resolve(process.cwd(), "public/news.css"), "utf8");
      expect(css).toMatch(
        /@media only screen and \(max-width:\s*640px\)[\s\S]*?\.tn-header-bar-left[\s\S]*?white-space:\s*normal/,
      );
      expect(css).not.toContain(".tn-header-bar-row--with-mid");
      expect(css).not.toMatch(/a\[href="\/profile"\][\s\S]*?text-overflow:\s*ellipsis/);
    });

    it("pins all third-party GitHub Actions to 40-char commit SHAs with persist-credentials: false and npm audit", () => {
      const ciYml = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
      const secYml = readFileSync(resolve(process.cwd(), ".github/workflows/security.yml"), "utf8");

      for (const yml of [ciYml, secYml]) {
        const usesMatches = Array.from(yml.matchAll(/uses:\s*([^\s#]+)/g)).map((m) => m[1]);
        expect(usesMatches.length).toBeGreaterThan(0);
        for (const ref of usesMatches) {
          expect(ref).toMatch(/@[0-9a-f]{40}$/);
        }
        expect(yml).toContain("persist-credentials: false");
      }
      expect(ciYml).toContain("npm audit --omit=dev --audit-level=high");
    });

    it("aligns TopNews package.json overrides for ws (^7.5.16) and es-toolkit (^1.54.0)", () => {
      const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as {
        overrides?: Record<string, unknown>;
      };
      expect(pkg.overrides?.["es-toolkit"]).toBe("^1.54.0");
      expect((pkg.overrides?.["jayson"] as { ws?: string } | undefined)?.ws).toBe("^7.5.16");
      expect(
        (pkg.overrides?.["@walletconnect/jsonrpc-ws-connection"] as { ws?: string } | undefined)
          ?.ws,
      ).toBe("^7.5.16");
    });
  });
});
