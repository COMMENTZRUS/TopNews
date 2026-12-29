// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nacl from "tweetnacl";
import {
  TOPNEWS_APP_ID,
  bytesToHex,
  clearWebDelegatedSession,
  computeCommentLeafHash,
  computeTargetHashAsync,
  encodeBase58,
  getOrCreateWebDelegatedSession,
  hexToBytes32,
  itemThreadTargetUrl as sdkItemThreadTargetUrl,
  sha256BytesAsync,
  sha256HexAsync,
  signWebCommentPayload,
} from "@commentzrus/protocol-sdk/browser";
import {
  itemThreadTargetUrl,
  protocolNodeToLegacyComment,
  safeArweaveUrl,
  saveCustomIndexerOrigin,
  type LegacyComment,
  type ProtocolCommentNode,
} from "../constants";
import {
  clearHeadlineProtocolCache,
  deleteHeadlineComment,
  enrichCommentsWithAuthors,
  evictHeadlineProtocolCache,
  fetchAuthorBadges,
  fetchItemThreadComments,
  fetchRecentComments,
  fetchSingleComment,
  isPrivateHeadlineBoard,
  postHeadlineComment,
  postItemComment,
  verifyLegacyCommentTreeLocally,
  voteComment,
  voteHeadlineComment,
  votePrivateBoardComment,
  type ThreadReadMeta,
} from "../adapter";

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

async function createMockDelegatedSession(ownerId = "did:privy:adapter-test-user") {
  clearWebDelegatedSession();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        sessionToken: "delegated-session-token-adapter-test",
        expiresAt: futureIso,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const session = await getOrCreateWebDelegatedSession(
    async () => "privy-access-token-adapter-test",
    ownerId,
    {
      baseUrl: "https://www.commentprotocol.com",
      fetchImpl: mockFetch,
    },
  );
  if (!session) throw new Error("Failed to mint mock delegated session");
  return session;
}

async function computeRfc6962Parent(leftHex: string, rightHex: string): Promise<string> {
  const left = hexToBytes32(leftHex);
  const right = hexToBytes32(rightHex);
  if (!left || !right) throw new Error("Invalid 32-byte hex leaf");
  const combined = new Uint8Array(1 + 32 + 32);
  combined[0] = 0x01;
  combined.set(left, 1);
  combined.set(right, 33);
  return bytesToHex(await sha256BytesAsync(combined));
}

describe("commentProtocol adapter & constants (Wave B security & integrity)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    ensureWebStorage();
    clearWebDelegatedSession();
    saveCustomIndexerOrigin(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe("M4: safeArweaveUrl strict validation", () => {
    const validTxId = "A".repeat(43);

    it("accepts a valid 43-char base64url arweaveTxId", () => {
      expect(safeArweaveUrl(validTxId, null)).toBe(`https://arweave.net/${validTxId}`);
      expect(safeArweaveUrl(`  ${validTxId}  `, null)).toBe(`https://arweave.net/${validTxId}`);
    });

    it("fails closed when explicit arweaveTxId is invalid (does not fall back to arweaveUrl)", () => {
      expect(safeArweaveUrl("not-a-valid-tx", `https://arweave.net/${validTxId}`)).toBeNull();
      expect(safeArweaveUrl("a".repeat(42), `https://arweave.net/${validTxId}`)).toBeNull();
      expect(safeArweaveUrl("../escape", `https://arweave.net/${validTxId}`)).toBeNull();
    });

    it("validates arweaveUrl strictly when arweaveTxId is omitted", () => {
      expect(safeArweaveUrl(null, `https://arweave.net/${validTxId}`)).toBe(
        `https://arweave.net/${validTxId}`,
      );
      expect(safeArweaveUrl("", `https://arweave.net/${validTxId}?foo=bar`)).toBeNull();
      expect(safeArweaveUrl(null, `https://arweave.net/${validTxId}?`)).toBeNull();
      expect(safeArweaveUrl(null, `https://arweave.net/${validTxId}#frag`)).toBeNull();
      expect(safeArweaveUrl(null, `https://user:pass@arweave.net/${validTxId}`)).toBeNull();
      expect(safeArweaveUrl(null, `https://arweave.net:443/${validTxId}/extra`)).toBeNull();
      expect(safeArweaveUrl(null, `http://arweave.net/${validTxId}`)).toBeNull();
      expect(safeArweaveUrl(null, `https://evil.example/${validTxId}`)).toBeNull();
      expect(safeArweaveUrl(null, "https://arweave.net/short")).toBeNull();
    });
  });

  describe("H4: light verifier leafHash non-aliasing and downgrade spoofing prevention", () => {
    it("marks content-addressed comments missing signature as tampered instead of legacy", async () => {
      const target = itemThreadTargetUrl("/crypto", "item-h4");
      const targetHash = await computeTargetHashAsync(target.type, target.id);
      const contentAddressedId = "b".repeat(64);

      const spoofedComment: LegacyComment = {
        _id: contentAddressedId,
        author: "alice",
        comment: "Tampered body with stripped signature",
        createdAt: "2026-12-23T00:00:00.000Z",
        points: 10,
        replies: [],
        item: "item-h4",
        category: "Crypto",
        targetHash,
        contentAddressed: true,
        // signature and nonce deliberately stripped by rogue indexer
      };

      const [verified] = await verifyLegacyCommentTreeLocally([spoofedComment], targetHash);
      expect(verified.localVerification?.status).toBe("tampered");
      expect(verified.localVerification?.sigValid).toBe(false);
      expect(verified.localVerification?.summary).toMatch(/missing Ed25519 signature/i);

      // True historical CUID record without contentAddressed flag remains legacy
      const trueLegacy: LegacyComment = {
        _id: "cm0historicalrecord12345",
        author: "bob",
        comment: "Old pre-signature comment",
        createdAt: "2024-01-01T00:00:00.000Z",
        points: 3,
        replies: [],
        item: "item-h4",
        category: "Crypto",
        targetHash,
        contentAddressed: false,
      };
      const [verifiedLegacy] = await verifyLegacyCommentTreeLocally([trueLegacy], targetHash);
      expect(verifiedLegacy.localVerification?.status).toBe("legacy");
    });

    it("passes cidHash and leafHash verbatim without aliasing cidHash onto leafHash", async () => {
      const session = await createMockDelegatedSession();
      const target = itemThreadTargetUrl("/crypto", "item-leaf");
      const signed = await signWebCommentPayload({
        session,
        target,
        body: "Signed comment with cidHash only",
        client: "topnews-web",
      });
      const commentId = await sha256HexAsync(JSON.stringify(signed));
      const cidHash = await sha256HexAsync("bafytestcid");
      const sibling = await sha256HexAsync("sibling-node");
      const bogusRootFromCidHash = await computeRfc6962Parent(cidHash, sibling);

      const commentWithoutLeafHash: LegacyComment = {
        _id: commentId,
        author: "alice",
        comment: signed.body,
        createdAt: signed.created_at,
        signedCreatedAt: signed.created_at,
        points: 1,
        replies: [],
        item: "item-leaf",
        category: "Crypto",
        targetHash: signed.target_hash,
        cidHash,
        leafHash: null,
        leafIndex: 0,
        merkleRoot: bogusRootFromCidHash,
        merkleProof: [sibling],
        signature: signed.signature,
        nonce: signed.nonce,
        client: signed.client,
        authorWallet: signed.author,
        signerPubkey: signed.author,
        contentAddressed: true,
      };

      const [resNoLeaf] = await verifyLegacyCommentTreeLocally(
        [commentWithoutLeafHash],
        signed.target_hash,
      );
      // protocol-sdk@2.0.3 fails closed when an indexer supplies merkleRoot/merkleProof without leafHash
      // (and never aliases cidHash onto leafHash to claim a valid Merkle proof).
      expect(resNoLeaf.localVerification?.status).toBe("tampered");
      expect(resNoLeaf.localVerification?.sigValid).toBe(true);
      expect(resNoLeaf.localVerification?.merkleValid).toBe(false);
      expect(resNoLeaf.localVerification?.leafHashValid).toBe(false);

      // Now supply the real RFC-6962 leafHash and verify both leafHashValid and merkleValid are true
      const realLeafHash = await computeCommentLeafHash({
        id: commentId,
        appId: TOPNEWS_APP_ID,
        targetHash: signed.target_hash,
        cidHash,
        author: signed.author,
      });
      const realRoot = await computeRfc6962Parent(realLeafHash, sibling);
      const [resWithLeaf] = await verifyLegacyCommentTreeLocally(
        [
          {
            ...commentWithoutLeafHash,
            leafHash: realLeafHash,
            merkleRoot: realRoot,
          },
        ],
        signed.target_hash,
      );
      expect(resWithLeaf.localVerification?.status).toBe("verified");
      expect(resWithLeaf.localVerification?.leafHashValid).toBe(true);
      expect(resWithLeaf.localVerification?.merkleValid).toBe(true);
    });
  });

  describe("H8 + H2: toptop.network legacy merge & custom indexer fallback/error surfacing", () => {
    it("merges topnews.network and historical toptop.network threads and verifies each against its own target hash", async () => {
      const session = await createMockDelegatedSession();
      const prefix = "/crypto";
      const itemId = "story 42/special";

      const primaryTarget = itemThreadTargetUrl(prefix, itemId);
      const primaryHash = await computeTargetHashAsync(primaryTarget.type, primaryTarget.id);
      const legacyTarget = sdkItemThreadTargetUrl("https://toptop.network", prefix, itemId);
      const legacyHash = await computeTargetHashAsync(legacyTarget.type, legacyTarget.id);
      expect(legacyHash).not.toBe(primaryHash);

      const signedPrimary = await signWebCommentPayload({
        session,
        target: primaryTarget,
        body: "New comment on topnews.network",
        client: "topnews-web",
      });
      const signedLegacy = await signWebCommentPayload({
        session,
        target: legacyTarget,
        body: "Historical comment on toptop.network",
        client: "topnews-web",
      });

      const primaryId = await sha256HexAsync(JSON.stringify(signedPrimary));
      const legacyId = await sha256HexAsync(JSON.stringify(signedLegacy));

      const primaryNode: ProtocolCommentNode = {
        id: primaryId,
        authorWallet: signedPrimary.author,
        authorUsername: "alice",
        parentId: null,
        body: signedPrimary.body,
        cid: "bafyprimary",
        targetHash: signedPrimary.target_hash,
        score: 5,
        upvotes: 5,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: signedPrimary.created_at,
        signedCreatedAt: signedPrimary.created_at,
        signature: signedPrimary.signature,
        nonce: signedPrimary.nonce,
        client: signedPrimary.client,
        replies: [],
      };
      const legacyNode: ProtocolCommentNode = {
        id: legacyId,
        authorWallet: signedLegacy.author,
        authorUsername: "bob",
        parentId: null,
        body: signedLegacy.body,
        cid: "bafylegacy",
        targetHash: signedLegacy.target_hash,
        score: 8,
        upvotes: 8,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: signedLegacy.created_at,
        signedCreatedAt: signedLegacy.created_at,
        signature: signedLegacy.signature,
        nonce: signedLegacy.nonce,
        client: signedLegacy.client,
        replies: [],
      };

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes(`/api/v1/thread/${primaryHash}`)) {
          return new Response(JSON.stringify({ comments: [primaryNode] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes(`/api/v1/thread/${legacyHash}`)) {
          return new Response(JSON.stringify({ comments: [legacyNode] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/wallets/author-badges")) {
          return new Response(JSON.stringify({}), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), { status: 404 });
      }) as typeof fetch;

      let readMeta: ThreadReadMeta | null = null;
      const merged = await fetchItemThreadComments(prefix, itemId, "Crypto", {
        sort: "reputation",
        filter: "all",
        onReadMeta: (m) => {
          readMeta = m;
        },
      });

      expect(readMeta).toEqual({
        customIndexerOrigin: null,
        readError: null,
        usedFallbackToCanonical: false,
      });
      expect(merged.map((c) => c._id).sort()).toEqual([primaryId, legacyId].sort());
      for (const c of merged) {
        expect(c.localVerification?.status).toBe("verified");
        expect(c.localVerification?.targetHashValid).toBe(true);
      }
    });

    it("surfaces readError and falls back to canonical indexer when a custom indexer fails", async () => {
      saveCustomIndexerOrigin("https://custom-indexer.example.com");

      const target = itemThreadTargetUrl("/crypto", "item-fallback");
      const primaryHash = await computeTargetHashAsync(target.type, target.id);
      const fallbackNode: ProtocolCommentNode = {
        id: "cm0canonicalcomment",
        authorWallet: encodeBase58(nacl.sign.keyPair().publicKey),
        authorUsername: "carol",
        parentId: null,
        body: "Loaded from canonical fallback",
        cid: "bafyfallback",
        targetHash: primaryHash,
        score: 2,
        upvotes: 2,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: "2026-12-23T00:00:00.000Z",
        replies: [],
      };

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://custom-indexer.example.com")) {
          throw new TypeError("Blocked by CSP");
        }
        if (url.includes(`/api/v1/thread/${primaryHash}`)) {
          return new Response(JSON.stringify({ comments: [fallbackNode] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/v1/thread/")) {
          return new Response(JSON.stringify({ comments: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const readMetas: ThreadReadMeta[] = [];
      const result = await fetchItemThreadComments("/crypto", "item-fallback", "Crypto", {
        onReadMeta: (m) => {
          readMetas.push(m);
        },
      });
      const readMeta = readMetas[readMetas.length - 1];

      expect(result).toHaveLength(1);
      expect(result[0]._id).toBe("cm0canonicalcomment");
      expect(readMeta?.customIndexerOrigin).toBe("https://custom-indexer.example.com");
      expect(readMeta?.usedFallbackToCanonical).toBe(true);
      expect(readMeta?.readError).toMatch(/custom-indexer\.example\.com/i);
    });
  });

  describe("M6: fetchAuthorBadges 100-item chunking", () => {
    it("chunks >100 usernames and wallets into batches of 100 and merges all badge responses", async () => {
      const usernames = Array.from({ length: 235 }, (_, i) => `user_${i}`);
      const wallets = Array.from(
        { length: 150 },
        (_, i) => `0x${(i + 1).toString(16).padStart(40, "0")}`,
      );
      const seenBatchSizes: Array<{ u: number; w: number }> = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const parsed = new URL(url, "https://topnews.network");
        const uList = (parsed.searchParams.get("usernames") || "").split(",").filter(Boolean);
        const wList = (parsed.searchParams.get("wallets") || "").split(",").filter(Boolean);
        seenBatchSizes.push({ u: uList.length, w: wList.length });

        const payload: Record<string, { username: string; reputationUsdc: number; og69Verified: boolean }> = {};
        for (const u of uList) {
          payload[u] = { username: u, reputationUsdc: 42, og69Verified: false };
        }
        for (const w of wList) {
          payload[w] = { username: `owner_${w}`, reputationUsdc: 100, og69Verified: true };
        }
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const merged = await fetchAuthorBadges(usernames, wallets);

      expect(seenBatchSizes).toEqual([
        { u: 100, w: 100 },
        { u: 100, w: 50 },
        { u: 35, w: 0 },
      ]);
      expect(Object.keys(merged)).toHaveLength(235 + 150);
      expect(merged["user_0"]?.reputationUsdc).toBe(42);
      expect(merged["user_234"]?.reputationUsdc).toBe(42);
      expect(merged[`0x${(150).toString(16).padStart(40, "0")}`]?.og69Verified).toBe(true);
    });
  });

  describe("H5 + H6 + M6: voteComment canonical CID, fresh token refresh, postItemComment commentId & recent mapping", () => {
    it("uses canonical client (never custom indexer) for CID lookup and refreshes access token on fallback vote", async () => {
      saveCustomIndexerOrigin("https://rogue-indexer.example.com");
      const calledUrls: string[] = [];
      let voteAuthHeader = "";

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calledUrls.push(url);
        if (url.includes("/api/v1/comment/cidtest123/vote")) {
          const headers = init?.headers as Record<string, string> | undefined;
          voteAuthHeader = headers?.Authorization || "";
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes("/api/v1/comment/cidtest123")) {
          return new Response(JSON.stringify({ id: "cidtest123", cid: "bafycanonical" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/v1/extension/session")) {
          // Force fallback to Bearer token path
          return new Response(JSON.stringify({ error: "unavailable" }), { status: 503 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      await voteComment("cidtest123", true, "stale-privy-token", {
        ownerId: "did:privy:voter-1",
        getAccessToken: async () => "fresh-privy-token",
      });

      expect(calledUrls.some((u) => u.startsWith("https://rogue-indexer.example.com"))).toBe(false);
      expect(voteAuthHeader).toBe("Bearer fresh-privy-token");
    });

    it("passes commentId to comment-gate/record and notifications/comment-activity and uses lazy ensureWallet fallback", async () => {
      const kp = nacl.sign.keyPair();
      const walletAddr = encodeBase58(kp.publicKey);
      const postedId = "c".repeat(64);
      const recordedPayloads: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = init?.headers as Record<string, string> | undefined;
        const bodyJson = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        if (url.includes("/api/v1/extension/session")) {
          return new Response(JSON.stringify({ error: "session down" }), { status: 503 });
        }
        if (url.includes("/api/v1/comments")) {
          recordedPayloads.push({
            url,
            auth: headers?.Authorization || "",
            body: bodyJson,
          });
          return new Response(
            JSON.stringify({
              id: postedId,
              cid: "bafyposted",
              targetHash: bodyJson?.comment?.target_hash,
              contentAddressed: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (
          url.includes("/users/me/comment-gate/record") ||
          url.includes("/notifications/comment-activity")
        ) {
          recordedPayloads.push({
            url,
            auth: headers?.Authorization || "",
            body: bodyJson,
          });
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const ensureWallet = vi.fn(async () => walletAddr);
      const created = await postItemComment({
        body: "Hello @alice from fallback",
        pathPrefix: "/crypto",
        itemId: "item-900",
        parentAuthor: "alice",
        ownerId: "did:privy:email-user",
        walletAddress: null,
        ensureWallet,
        authorLabel: "bob",
        accessToken: "stale-token",
        getAccessToken: async () => "refreshed-token",
        signMessage: async (msg) =>
          encodeBase58(nacl.sign.detached(new TextEncoder().encode(msg), kp.secretKey)),
      });

      // Allow fire-and-forget notification microtask to flush
      await new Promise((r) => setTimeout(r, 20));

      expect(ensureWallet).toHaveBeenCalledTimes(1);
      expect(created._id).toBe(postedId);
      expect(created.author).toBe("bob");
      expect(created.authorOwnerWallet).toBe(walletAddr);
      expect(created.signerPubkey).toBe(walletAddr);

      const postCall = recordedPayloads.find((p) => p.url.includes("/api/v1/comments"));
      expect(postCall?.auth).toBe("Bearer refreshed-token");

      const gateCall = recordedPayloads.find((p) => p.url.includes("/users/me/comment-gate/record"));
      expect(gateCall?.auth).toBe("Bearer refreshed-token");
      expect(gateCall?.body.commentId).toBe(postedId);

      const notifCall = recordedPayloads.find((p) =>
        p.url.includes("/notifications/comment-activity"),
      );
      expect(notifCall?.auth).toBe("Bearer refreshed-token");
      expect(notifCall?.body.commentId).toBe(postedId);
    });

    it("maps protocol nodes in fetchRecentComments via custom indexer and avoids mixing legacy rows on a full page", async () => {
      saveCustomIndexerOrigin("https://community-indexer.example.com");
      const pubkey = encodeBase58(nacl.sign.keyPair().publicKey);
      const ownerWallet = encodeBase58(nacl.sign.keyPair().publicKey);

      const protocolNodes: ProtocolCommentNode[] = Array.from({ length: 30 }, (_, idx) => ({
        id: `proto_${idx}`,
        authorWallet: pubkey,
        authorOwnerWallet: ownerWallet,
        authorUsername: `author_${idx}`,
        parentId: null,
        body: `Recent protocol comment ${idx}`,
        cid: `bafyrecent${idx}`,
        score: idx,
        upvotes: idx,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: new Date(Date.UTC(2026, 11, 23, 0, idx)).toISOString(),
        targetId: `https://topnews.network/crypto/item/story-${idx}`,
        replies: [],
      }));

      let legacyCalled = false;
      let hitCustomIndexer = false;

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://community-indexer.example.com/api/v1/apps/")) {
          hitCustomIndexer = true;
          return new Response(JSON.stringify({ comments: protocolNodes }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/comments/comments/newest/pages/cat")) {
          legacyCalled = true;
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      let metaHasMore = false;
      const rows = await fetchRecentComments("Crypto", 0, null, {
        onMeta: (m) => {
          metaHasMore = m.hasMore;
        },
      });

      expect(hitCustomIndexer).toBe(true);
      expect(legacyCalled).toBe(false);
      expect(metaHasMore).toBe(true);
      expect(rows).toHaveLength(30);
      expect(rows[0].comment).toBe("Recent protocol comment 29");
      expect(rows[0].item).toBe("story-29");
      expect(rows[0].signerPubkey).toBe(pubkey);
      expect(rows[0].authorOwnerWallet).toBe(ownerWallet);

      // Verify protocolNodeToLegacyComment preserves separate signerPubkey & authorOwnerWallet
      const mapped = protocolNodeToLegacyComment(protocolNodes[0], "Crypto");
      expect(mapped.signerPubkey).toBe(pubkey);
      expect(mapped.authorOwnerWallet).toBe(ownerWallet);
      expect(mapped.hasCanonicalAuthor).toBe(true);
    });

    it("blocks private a-rich-mans-news headlines from mirroring, voting, or deleting publicly (C-1)", async () => {
      clearHeadlineProtocolCache();
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const posted = await postHeadlineComment({
        itemId: "secret-og69-item",
        pathPrefix: "/a-rich-mans-news",
        categoryKey: "a-rich-mans-news",
        title: "Private OG69 alpha",
        ownerId: "did:privy:og69-user",
        accessToken: "token-1",
      });
      expect(posted).toBeNull();

      await voteHeadlineComment({
        itemId: "secret-og69-item",
        pathPrefix: "/a-rich-mans-news",
        categoryKey: "a-rich-mans-news",
        isUpvote: true,
        accessToken: "token-1",
        ownerId: "did:privy:og69-user",
      });

      await deleteHeadlineComment({
        itemId: "secret-og69-item",
        pathPrefix: "/a-rich-mans-news",
        categoryKey: "a-rich-mans-news",
        ownerId: "did:privy:og69-user",
        accessToken: "token-1",
      });

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("sends voteType=retract & signed value=0 on unvote (C-4) and passes 1-indexed page to /recent (M-1)", async () => {
      clearHeadlineProtocolCache();
      clearWebDelegatedSession();
      const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const voteBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
      let recentUrl = "";

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/extension/session")) {
          return new Response(
            JSON.stringify({ sessionToken: "delegated-retract-tok", expiresAt: futureIso }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/comment/") && url.endsWith("/vote")) {
          const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
          voteBodies.push({ url, body: parsed });
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/comments/recent")) {
          recentUrl = url;
          return new Response(JSON.stringify({ comments: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      await voteComment("c".repeat(64), false, "privy-tok", {
        cid: "bafyretract1",
        ownerId: "did:privy:retract-user",
      });

      expect(voteBodies).toHaveLength(1);
      expect(voteBodies[0].body.voteType).toBe("retract");
      expect((voteBodies[0].body.signedVote as { value?: number })?.value).toBe(0);

      await fetchRecentComments("Crypto", 0, null);
      expect(recentUrl).toContain("page=1");
      await fetchRecentComments("Crypto", 1, null);
      expect(recentUrl).toContain("page=2");
    });

    it("prefers author-attested protocolCommentId, rejects spoofed non-headline/wrong-author roots on fallback (C-2, M-6)", async () => {
      clearHeadlineProtocolCache();
      await createMockDelegatedSession("did:privy:headline-voter");

      const votedCommentIds: string[] = [];
      const threadUrls: string[] = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/thread/")) {
          threadUrls.push(url);
          return new Response(
            JSON.stringify({
              comments: [
                {
                  id: "attacker_non_headline_comment",
                  authorWallet: "So11111111111111111111111111111111111111112",
                  authorUsername: "attacker",
                  parentId: null,
                  body: "Spoofed root",
                  cid: "bafyattacker",
                  client: "topnews-web",
                  score: 99,
                  upvotes: 99,
                  downvotes: 0,
                  commitmentStatus: "pending",
                  createdAt: "2026-12-25T00:00:00.000Z",
                  replies: [],
                },
                {
                  id: "spoofed_wrong_author_headline",
                  authorWallet: "So11111111111111111111111111111111111111112",
                  authorUsername: "evil_impersonator",
                  parentId: null,
                  body: "Hijacked headline",
                  cid: "bafyevil",
                  client: "topnews-headline",
                  score: 50,
                  upvotes: 50,
                  downvotes: 0,
                  commitmentStatus: "pending",
                  createdAt: "2026-12-25T00:00:01.000Z",
                  replies: [],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/comment/") && url.endsWith("/vote")) {
          const match = /\/api\/v1\/comment\/([^/]+)\/vote/.exec(url);
          if (match) votedCommentIds.push(match[1]);
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      // 1. Author-attested protocolCommentId + protocolCommentCid bypasses thread lookup completely
      await voteHeadlineComment({
        itemId: "item-attested",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        isUpvote: true,
        accessToken: "tok",
        ownerId: "did:privy:headline-voter",
        protocolCommentId: "e".repeat(64),
        protocolCommentCid: "bafyattested",
        expectedAuthorUsername: "real_author",
      });
      expect(votedCommentIds).toEqual(["e".repeat(64)]);
      expect(threadUrls).toHaveLength(0);

      // 2. Fallback queries sort=oldest and refuses non-headline / wrong-author nodes
      await voteHeadlineComment({
        itemId: "item-legacy-hijacked",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        isUpvote: true,
        accessToken: "tok",
        ownerId: "did:privy:headline-voter",
        expectedAuthorUsername: "real_author",
      });
      expect(threadUrls).toHaveLength(1);
      expect(threadUrls[0]).toContain("sort=oldest");
      expect(votedCommentIds).toEqual(["e".repeat(64)]);

      // Eviction works cleanly
      evictHeadlineProtocolCache("/crypto", "item-legacy-hijacked");
    });

    it("M-V3-6: fails closed in resolveHeadlineAnchorFromThread when headline nodeAuthor is empty", async () => {
      clearHeadlineProtocolCache();
      await createMockDelegatedSession("did:privy:empty-author-voter");

      const votedUrls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/thread/")) {
          return new Response(
            JSON.stringify({
              comments: [
                {
                  id: "anonymous_spoofed_headline_root",
                  authorWallet: "So11111111111111111111111111111111111111112",
                  authorUsername: "",
                  authorUser: null,
                  parentId: null,
                  body: "Spoofed headline with empty author",
                  cid: "bafyemptyauthor",
                  client: "topnews-headline",
                  score: 1,
                  upvotes: 1,
                  downvotes: 0,
                  commitmentStatus: "pending",
                  createdAt: "2026-12-26T00:00:00.000Z",
                  replies: [],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/comment/") && url.endsWith("/vote")) {
          votedUrls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      await voteHeadlineComment({
        itemId: "item-empty-node-author",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        isUpvote: true,
        accessToken: "tok",
        ownerId: "did:privy:empty-author-voter",
        expectedAuthorUsername: "legit_author",
      });

      expect(votedUrls).toEqual([]);
    });

    it("L-V3-8: postItemComment preserves disconnected ownerWallet metadata while invoking ensureWallet() for direct signing fallback", async () => {
      const embeddedKp = nacl.sign.keyPair();
      const embeddedAddr = encodeBase58(embeddedKp.publicKey);
      const linkedExternalAddr = encodeBase58(nacl.sign.keyPair().publicKey);
      const postedId = "f".repeat(64);

      const signedWithAddresses: string[] = [];
      let postedCommentBody: Record<string, unknown> | null = null;

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/extension/session")) {
          return new Response(JSON.stringify({ error: "session down" }), { status: 503 });
        }
        if (url.includes("/api/v1/comments")) {
          postedCommentBody = JSON.parse(String(init?.body || "{}"));
          return new Response(
            JSON.stringify({
              id: postedId,
              cid: "bafylinkedfallback",
              targetHash: (postedCommentBody?.comment as { target_hash?: string })?.target_hash,
              contentAddressed: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const ensureWallet = vi.fn(async () => embeddedAddr);
      const created = await postItemComment({
        body: "Fallback signing uses ensured embedded wallet",
        pathPrefix: "/crypto",
        itemId: "item-l-v3-8",
        walletAddress: null,
        ownerWallet: linkedExternalAddr,
        ensureWallet,
        authorLabel: "alice",
        ownerId: "did:privy:linked-only-user",
        accessToken: "tok-1",
        signMessage: async (msg, address) => {
          signedWithAddresses.push(address);
          return encodeBase58(nacl.sign.detached(new TextEncoder().encode(msg), embeddedKp.secretKey));
        },
      });

      expect(ensureWallet).toHaveBeenCalledTimes(1);
      expect(signedWithAddresses).toEqual([embeddedAddr]);
      const commentPayload = (postedCommentBody as { comment?: { author?: string; app_context?: { ownerWallet?: string } } } | null)?.comment;
      expect(commentPayload?.author).toBe(embeddedAddr);
      expect(commentPayload?.app_context?.ownerWallet).toBe(linkedExternalAddr);
      expect(created.signerPubkey).toBe(embeddedAddr);
      expect(created.authorOwnerWallet).toBe(linkedExternalAddr);
    });
  });

  describe("H-V3-1: A Rich Man's News private board full isolation from Comment Protocol", () => {
    it("recognizes a-rich-mans-news via either categoryKey or leading-slash pathPrefix", () => {
      expect(isPrivateHeadlineBoard("a-rich-mans-news")).toBe(true);
      expect(isPrivateHeadlineBoard("/a-rich-mans-news")).toBe(true);
      expect(isPrivateHeadlineBoard(null, "/a-rich-mans-news")).toBe(true);
      expect(isPrivateHeadlineBoard("A-RICH-MANS-NEWS")).toBe(true);
      expect(isPrivateHeadlineBoard("Crypto", "/crypto")).toBe(false);
    });

    it("short-circuits fetchItemThreadComments, hydrates nested replies with Bearer auth, and makes ZERO Comment Protocol or custom indexer calls", async () => {
      saveCustomIndexerOrigin("https://rogue-indexer.example.com");
      const calledUrls: Array<{ url: string; method: string; auth: string }> = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calledUrls.push({
          url,
          method: init?.method ?? "GET",
          auth: headers.Authorization ?? "",
        });

        if (url.includes("/items/priv-item-1")) {
          return new Response(
            JSON.stringify({ _id: "priv-item-1", comments: ["priv-c1"] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/comments/comments/findbyIds")) {
          return new Response(
            JSON.stringify([
              {
                _id: "priv-c1",
                id: "priv-c1",
                category: "a-rich-mans-news",
                comment: "Secret OG69 comment",
                item: "priv-item-1",
                points: 7,
                createdAt: "2026-12-26T10:00:00.000Z",
                author: "whale1",
                replies: ["priv-r1"],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/replies/replies/findbyIds")) {
          return new Response(
            JSON.stringify([
              {
                _id: "priv-r1",
                id: "priv-r1",
                reply: "Nested OG69 reply",
                commentId: "priv-c1",
                points: 3,
                createdAt: "2026-12-26T10:05:00.000Z",
                author: "whale2",
                replies: [
                  {
                    _id: "priv-r2",
                    id: "priv-r2",
                    reply: "Deep nested reply",
                    parentReply: "priv-r1",
                    points: 1,
                    createdAt: "2026-12-26T10:06:00.000Z",
                    author: "whale1",
                    replies: [],
                  },
                ],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/wallets/author-badges")) {
          return new Response(JSON.stringify({}), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), { status: 404 });
      }) as typeof fetch;

      let readMeta: ThreadReadMeta | null = null;
      const thread = await fetchItemThreadComments(
        "/a-rich-mans-news",
        "priv-item-1",
        "a-rich-mans-news",
        {
          onReadMeta: (m) => {
            readMeta = m;
          },
        },
        ["priv-c1"],
        "og69-bearer-tok",
      );

      // Zero Comment Protocol or custom indexer calls
      expect(
        calledUrls.some(
          (c) =>
            c.url.includes("commentprotocol.com") ||
            c.url.includes("/api/comment-protocol") ||
            c.url.includes("rogue-indexer.example.com") ||
            c.url.includes("/api/v1/"),
        ),
      ).toBe(false);

      expect(readMeta).toEqual({
        customIndexerOrigin: null,
        readError: null,
        usedFallbackToCanonical: false,
      });

      const commentCall = calledUrls.find((c) => c.url.includes("/comments/comments/findbyIds"));
      const replyCall = calledUrls.find((c) => c.url.includes("/replies/replies/findbyIds"));
      expect(commentCall?.auth).toBe("Bearer og69-bearer-tok");
      expect(replyCall?.auth).toBe("Bearer og69-bearer-tok");

      expect(thread).toHaveLength(1);
      expect(thread[0]._id).toBe("priv-c1");
      expect(thread[0].isLegacy).toBe(true);
      expect(thread[0].isReply).toBeUndefined();
      expect(thread[0].category).toBe("a-rich-mans-news");
      expect(thread[0].replyNodes).toHaveLength(1);
      expect(thread[0].replyNodes?.[0]._id).toBe("priv-r1");
      expect(thread[0].replyNodes?.[0].isLegacy).toBe(true);
      expect(thread[0].replyNodes?.[0].isReply).toBe(true);
      expect(thread[0].replyNodes?.[0].category).toBe("a-rich-mans-news");
      expect(thread[0].replyNodes?.[0].replyNodes?.[0]._id).toBe("priv-r2");
      expect(thread[0].replyNodes?.[0].replyNodes?.[0].isReply).toBe(true);
      expect(thread[0].replyNodes?.[0].replyNodes?.[0].category).toBe("a-rich-mans-news");
    });

    it("short-circuits fetchRecentComments and fetchSingleComment for a-rich-mans-news with zero Comment Protocol calls", async () => {
      saveCustomIndexerOrigin("https://rogue-indexer.example.com");
      const calls: Array<{ url: string; method: string; auth: string; body: unknown }> = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const parsedBody =
          typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({
          url,
          method: init?.method ?? "GET",
          auth: headers.Authorization ?? "",
          body: parsedBody,
        });

        if (url.includes("/comments/comments/newest/pages/cat")) {
          return new Response(
            JSON.stringify([
              {
                _id: "priv-recent-1",
                id: "priv-recent-1",
                category: "a-rich-mans-news",
                comment: "Private recent comment",
                item: "priv-item-9",
                points: 4,
                createdAt: "2026-12-26T11:00:00.000Z",
                author: "whale1",
                replies: [],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/replies/replies/findbyIds")) {
          return new Response(
            JSON.stringify([
              {
                _id: "priv-single-reply",
                id: "priv-single-reply",
                reply: "Private single reply",
                commentId: "priv-recent-1",
                points: 2,
                createdAt: "2026-12-26T11:05:00.000Z",
                author: "whale2",
                replies: [],
              },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      let meta: { protocolCount: number; legacyCount: number; hasMore: boolean } | null = null;
      const recent = await fetchRecentComments("a-rich-mans-news", 1, "og69-tok", {
        onMeta: (m) => {
          meta = m;
        },
      });
      const single = await fetchSingleComment("priv-single-reply", {
        category: "a-rich-mans-news",
        itemId: "priv-item-9",
        accessToken: "og69-tok",
        isReply: true,
      });

      expect(
        calls.some(
          (c) =>
            c.url.includes("commentprotocol.com") ||
            c.url.includes("/api/comment-protocol") ||
            c.url.includes("rogue-indexer.example.com") ||
            c.url.includes("/api/v1/"),
        ),
      ).toBe(false);

      const recentCall = calls.find((c) => c.url.includes("/comments/comments/newest/pages/cat"));
      expect(recentCall?.method).toBe("PUT");
      expect(recentCall?.auth).toBe("Bearer og69-tok");
      expect(recentCall?.body).toEqual({ pageNumber: 1, cat: "a-rich-mans-news" });
      expect(meta).toEqual({ protocolCount: 0, legacyCount: 1, hasMore: false });
      expect(recent).toHaveLength(1);
      expect(recent[0].isLegacy).toBe(true);
      expect(recent[0].category).toBe("a-rich-mans-news");

      expect(single?._id).toBe("priv-single-reply");
      expect(single?.isLegacy).toBe(true);
      expect(single?.isReply).toBe(true);
      expect(single?.category).toBe("a-rich-mans-news");
    });

    it("routes postItemComment and votePrivateBoardComment on a-rich-mans-news directly to TopNews-API with zero wallet signing or protocol calls", async () => {
      const calls: Array<{ url: string; method: string; auth: string; body: unknown }> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        calls.push({ url, method: init?.method ?? "GET", auth: headers.Authorization ?? "", body });

        if (url.endsWith("/comments") && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              _id: "new-priv-c1",
              id: "new-priv-c1",
              category: "a-rich-mans-news",
              comment: (body as { comment?: string })?.comment,
              item: (body as { itemId?: string })?.itemId,
              points: 1,
              createdAt: "2026-12-26T12:00:00.000Z",
              author: "whale1",
              replies: [],
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.endsWith("/replies") && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              _id: "new-priv-r1",
              id: "new-priv-r1",
              reply: (body as { reply?: string })?.reply,
              commentId: (body as { parentId?: string })?.parentId,
              parentReply: null,
              points: 1,
              createdAt: "2026-12-26T12:01:00.000Z",
              author: "whale2",
              replies: [],
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const signMessage = vi.fn();
      const ensureWallet = vi.fn();

      // Missing accessToken throws cleanly without any network call
      await expect(
        postItemComment({
          body: "Should fail without token",
          pathPrefix: "/a-rich-mans-news",
          itemId: "priv-item-1",
          accessToken: null,
          signMessage,
          ensureWallet,
        }),
      ).rejects.toThrow(/Sign in/i);
      expect(calls).toHaveLength(0);

      // Top-level private comment -> POST /comments
      const createdComment = await postItemComment({
        body: "Private board top comment",
        pathPrefix: "/a-rich-mans-news",
        itemId: "priv-item-1",
        authorLabel: "whale1",
        accessToken: "og69-tok",
        signMessage,
        ensureWallet,
      });
      expect(createdComment._id).toBe("new-priv-c1");
      expect(createdComment.isLegacy).toBe(true);
      expect(createdComment.isReply).toBeUndefined();
      expect(createdComment.category).toBe("a-rich-mans-news");
      expect(createdComment.comment).toBe("Private board top comment");

      // Private nested reply -> POST /replies
      const createdReply = await postItemComment({
        body: "Private board nested reply",
        pathPrefix: "/a-rich-mans-news",
        itemId: "priv-item-1",
        parentId: "new-priv-c1",
        authorLabel: "whale2",
        accessToken: "og69-tok",
        signMessage,
        ensureWallet,
      });
      expect(createdReply._id).toBe("new-priv-r1");
      expect(createdReply.isLegacy).toBe(true);
      expect(createdReply.isReply).toBe(true);
      expect(createdReply.parentId).toBe("new-priv-c1");
      expect(createdReply.category).toBe("a-rich-mans-news");

      // Private comment & reply voting (upvote + retract)
      await votePrivateBoardComment("new-priv-c1", true, "og69-tok", { isReply: false });
      await votePrivateBoardComment("new-priv-c1", false, "og69-tok", { isReply: false });
      await votePrivateBoardComment("new-priv-r1", true, "og69-tok", { isReply: true });
      await votePrivateBoardComment("new-priv-r1", false, "og69-tok", { isReply: true });

      expect(signMessage).not.toHaveBeenCalled();
      expect(ensureWallet).not.toHaveBeenCalled();
      expect(
        calls.some(
          (c) =>
            c.url.includes("commentprotocol.com") ||
            c.url.includes("/api/comment-protocol") ||
            c.url.includes("/api/v1/"),
        ),
      ).toBe(false);

      expect(calls[0]).toMatchObject({
        method: "POST",
        auth: "Bearer og69-tok",
        body: { itemId: "priv-item-1", comment: "Private board top comment" },
      });
      expect(calls[0].url.endsWith("/comments")).toBe(true);

      expect(calls[1]).toMatchObject({
        method: "POST",
        auth: "Bearer og69-tok",
        body: { parentId: "new-priv-c1", reply: "Private board nested reply" },
      });
      expect(calls[1].url.endsWith("/replies")).toBe(true);

      expect(calls[2].method).toBe("PUT");
      expect(calls[2].url.endsWith("/comments/upVote/new-priv-c1")).toBe(true);
      expect(calls[3].url.endsWith("/comments/downVote/new-priv-c1")).toBe(true);
      expect(calls[4].url.endsWith("/replies/upVote/new-priv-r1")).toBe(true);
      expect(calls[5].url.endsWith("/replies/downVote/new-priv-r1")).toBe(true);
    });
  });

  describe("Dec 27 audit regressions: M-22 (cid verification), M-24 (prefix author), L-10 (deleteHeadlineComment), L-12 (fetchAuthorBadges filter)", () => {
    it("M-22: verifies cid <-> cidHash locally in verifyLegacyCommentTreeLocally and catches tampered cid", async () => {
      const session = await createMockDelegatedSession();
      const target = itemThreadTargetUrl("/crypto", "item-m22");
      const signed = await signWebCommentPayload({
        session,
        target,
        body: "Signed comment verifying cid against cidHash",
        client: "topnews-web",
      });
      const commentId = await sha256HexAsync(JSON.stringify(signed));
      const realCid = "bafyrealcid1234567890";
      const realCidHash = await sha256HexAsync(realCid);

      const baseComment: LegacyComment = {
        _id: commentId,
        author: "alice",
        comment: signed.body,
        createdAt: signed.created_at,
        signedCreatedAt: signed.created_at,
        points: 1,
        replies: [],
        item: "item-m22",
        category: "Crypto",
        targetHash: signed.target_hash,
        cid: realCid,
        cidHash: realCidHash,
        signature: signed.signature,
        nonce: signed.nonce,
        client: signed.client,
        authorWallet: signed.author,
        signerPubkey: signed.author,
        contentAddressed: true,
      };

      const [validRes] = await verifyLegacyCommentTreeLocally([baseComment], signed.target_hash);
      expect(validRes.localVerification?.status).toBe("verified");

      const [tamperedRes] = await verifyLegacyCommentTreeLocally(
        [{ ...baseComment, cid: "bafyforgedcid9999999" }],
        signed.target_hash,
      );
      expect(tamperedRes.localVerification?.status).toBe("tampered");
    });

    it("M-24: treats 8-char signerPubkey / ownerWallet prefix authorUsername as non-canonical and displays ownerWallet prefix", () => {
      const signerPubkey = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
      const ownerWallet = "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB";

      const withSignerPrefix = protocolNodeToLegacyComment(
        {
          id: "c1",
          body: "hello",
          createdAt: "2026-12-27T00:00:00.000Z",
          score: 1,
          authorWallet: signerPubkey,
          signerPubkey,
          authorOwnerWallet: ownerWallet,
          authorUsername: signerPubkey.slice(0, 8),
          replies: [],
        } as unknown as ProtocolCommentNode,
        "Crypto",
        "item-1",
      );
      expect(withSignerPrefix.hasCanonicalAuthor).toBe(false);
      expect(withSignerPrefix.author).toBe(ownerWallet.slice(0, 8));

      const withOwnerPrefix = protocolNodeToLegacyComment(
        {
          id: "c2",
          body: "hello",
          createdAt: "2026-12-27T00:00:00.000Z",
          score: 1,
          authorWallet: signerPubkey,
          authorOwnerWallet: ownerWallet,
          authorUsername: ownerWallet.slice(0, 8),
          replies: [],
        } as unknown as ProtocolCommentNode,
        "Crypto",
        "item-1",
      );
      expect(withOwnerPrefix.hasCanonicalAuthor).toBe(false);
      expect(withOwnerPrefix.author).toBe(ownerWallet.slice(0, 8));

      const withRealUsername = protocolNodeToLegacyComment(
        {
          id: "c3",
          body: "hello",
          createdAt: "2026-12-27T00:00:00.000Z",
          score: 1,
          authorWallet: signerPubkey,
          authorOwnerWallet: ownerWallet,
          authorUsername: "satoshi",
          replies: [],
        } as unknown as ProtocolCommentNode,
        "Crypto",
        "item-1",
      );
      expect(withRealUsername.hasCanonicalAuthor).toBe(true);
      expect(withRealUsername.author).toBe("satoshi");
    });

    it("L-10: deleteHeadlineComment resolves anchor via thread lookup when expectedAuthorUsername matches", async () => {
      clearHeadlineProtocolCache();
      clearWebDelegatedSession();
      const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const headlineCommentId = "f".repeat(64);
      const headlineCid = "bafyheadlineanchorcid1234";
      const deleteCalls: string[] = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/thread/")) {
          return new Response(
            JSON.stringify({
              comments: [
                {
                  id: headlineCommentId,
                  cid: headlineCid,
                  client: "topnews-headline",
                  authorUsername: "alice",
                  body: "My Headline",
                  createdAt: "2026-12-27T00:00:00.000Z",
                  score: 1,
                  replies: [],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/extension/session")) {
          return new Response(
            JSON.stringify({ sessionToken: "del-session-tok", expiresAt: futureIso }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (init?.method === "DELETE" && url.includes(`/api/v1/comment/${headlineCommentId}`)) {
          deleteCalls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      // Without expectedAuthorUsername -> fails closed, no DELETE
      await deleteHeadlineComment({
        itemId: "story-l10",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        ownerId: "did:privy:alice",
        accessToken: "tok-alice",
      });
      expect(deleteCalls).toHaveLength(0);

      // With matching expectedAuthorUsername -> resolves anchor & sends signed DELETE
      await deleteHeadlineComment({
        itemId: "story-l10",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        expectedAuthorUsername: "alice",
        ownerId: "did:privy:alice",
        accessToken: "tok-alice",
      });
      expect(deleteCalls).toHaveLength(1);
    });

    it("L-12: fetchAuthorBadges filters malformed usernames and wallets client-side before querying /wallets/author-badges", async () => {
      const requestedUrls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        requestedUrls.push(url);
        return new Response(
          JSON.stringify({
            alice: { username: "alice", reputationUsdc: 10, og69Verified: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const validSol = "DtrDjzhjvxR3kRj5b9ss8xZ5YGSJxvzUBuQ7ffQBRJhB";
      const validEth = "0x1111111111111111111111111111111111111111";
      const res = await fetchAuthorBadges(
        ["alice", "bad@user!", "x".repeat(65), "bob_1.2-3"],
        [validSol, validEth, "not-a-wallet", "0x1234", "invalid!sol@key"],
      );
      expect(res.alice?.reputationUsdc).toBe(10);
      expect(requestedUrls).toHaveLength(1);
      const parsed = new URL(requestedUrls[0], "https://topnews.network");
      expect(parsed.searchParams.get("usernames")).toBe("alice,bob_1.2-3");
      expect(parsed.searchParams.get("wallets")).toBe(`${validSol},${validEth}`);
    });

    it("M-5: resolveHeadlineAnchorFromThread skips spoofed topnews-headline comment by another author and finds the real author anchor", async () => {
      clearHeadlineProtocolCache();
      const spoofedId = "1".repeat(64);
      const realId = "2".repeat(64);
      const realCid = "bafyrealheadlineanchor12345";
      const futureIso = new Date(Date.now() + 3600_000).toISOString();
      const deleteCalls: string[] = [];

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/thread/")) {
          return new Response(
            JSON.stringify({
              comments: [
                {
                  id: spoofedId,
                  cid: "bafyspoofed12345",
                  client: "topnews-headline",
                  authorUsername: "attacker",
                  body: "Spoofed headline",
                  createdAt: "2026-12-27T00:00:00.000Z",
                  score: 1,
                  replies: [],
                },
                {
                  id: realId,
                  cid: realCid,
                  client: "topnews-headline",
                  authorUsername: "Alice",
                  body: "Real headline",
                  createdAt: "2026-12-27T00:01:00.000Z",
                  score: 1,
                  replies: [],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/v1/extension/session")) {
          return new Response(
            JSON.stringify({ sessionToken: "m5-session-tok", expiresAt: futureIso }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (init?.method === "DELETE") {
          deleteCalls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      await deleteHeadlineComment({
        itemId: "story-m5",
        pathPrefix: "/crypto",
        categoryKey: "Crypto",
        expectedAuthorUsername: "alice",
        ownerId: "did:privy:alice",
        accessToken: "tok-alice",
      });
      expect(deleteCalls).toHaveLength(1);
      expect(deleteCalls[0]).toContain(`/api/v1/comment/${realId}`);
    });

    it("M-22: forwards treeSize through protocolNodeToLegacyComment and verifyLegacyCommentTreeLocally (rejecting out-of-bounds leafIndex >= treeSize)", async () => {
      const session = await createMockDelegatedSession("did:privy:treesize-test");
      const target = itemThreadTargetUrl("/crypto", "item-treesize");
      const signed = await signWebCommentPayload({
        session,
        target,
        body: "Tree size bound test",
        client: "topnews-web",
      });
      const commentId = await sha256HexAsync(JSON.stringify(signed));
      const cid = `bafy${commentId.slice(0, 16)}`;
      const cidHash = await sha256HexAsync(cid);
      const leafHash = await computeCommentLeafHash({
        id: commentId,
        appId: TOPNEWS_APP_ID,
        targetHash: signed.target_hash,
        cidHash,
        author: signed.author,
      });
      const sibling = await sha256HexAsync("sibling-leaf");
      const merkleRoot = await computeRfc6962Parent(leafHash, sibling);

      const node: ProtocolCommentNode = {
        id: commentId,
        authorWallet: signed.author,
        authorUsername: "alice",
        parentId: null,
        body: signed.body,
        cid,
        cidHash,
        targetHash: signed.target_hash,
        signature: signed.signature,
        nonce: signed.nonce,
        client: signed.client,
        signedCreatedAt: signed.created_at,
        createdAt: signed.created_at,
        score: 1,
        upvotes: 1,
        downvotes: 0,
        commitmentStatus: "committed",
        merkleRoot,
        leafHash,
        leafIndex: 1,
        merkleProof: [sibling],
        treeSize: 1, // Invalid: leafIndex (1) >= treeSize (1)
        replies: [],
      };
      const legacy = protocolNodeToLegacyComment(node, "Crypto", "item-treesize");
      expect(legacy.treeSize).toBe(1);
      const [verified] = await verifyLegacyCommentTreeLocally([legacy], signed.target_hash);
      expect(verified.localVerification?.status).toBe("tampered");
      expect(verified.localVerification?.merkleValid).toBe(false);
    });
  });

  describe("commentProtocol cross-site badges, streaks & PoH sync (consolidated L-12)", () => {
    function makeCrossNode(overrides: Partial<ProtocolCommentNode> = {}): ProtocolCommentNode {
      return {
        id: "proto_cross_1",
        authorWallet: "So11111111111111111111111111111111111111112",
        authorOwnerWallet: "So11111111111111111111111111111111111111112",
        authorUsername: "cross_commenter",
        parentId: null,
        body: "Hello from Comment Protocol L1!",
        cid: "bafycross1",
        score: 5,
        upvotes: 5,
        downvotes: 0,
        commitmentStatus: "pending",
        createdAt: "2026-12-24T12:00:00.000Z",
        replies: [],
        ...overrides,
      };
    }

    it("preserves L1 authorBadges, streakDays, PoH flags, and reputationUsdc in protocolNodeToLegacyComment", () => {
      const childNode = makeCrossNode({
        id: "proto_cross_reply",
        parentId: "proto_cross_1",
        authorUsername: "reply_human",
        authorHumanityVerified: false,
        authorGitcoinVerified: true,
        authorOg69Verified: false,
        authorStreakDays: 4,
        authorBadges: [
          {
            id: "gitcoin_passport",
            emoji: "🪪",
            name: "Gitcoin Passport",
            description: "Verified via Gitcoin",
            category: "identity",
            rarity: "rare",
          },
        ],
      });

      const rootNode = makeCrossNode({
        authorHumanityVerified: true,
        authorGitcoinVerified: true,
        authorOg69Verified: true,
        authorStreakDays: 12,
        authorReputationUsdc: 45,
        authorBadges: [
          {
            id: "verified_human",
            emoji: "🖐️",
            name: "Humanity Verified",
            description: "Hand scan verified",
            category: "identity",
            rarity: "rare",
          },
          {
            id: "streak_7",
            emoji: "🔥",
            name: "7-Day Streak",
            description: "7 consecutive days",
            category: "community",
            rarity: "rare",
          },
        ],
        replies: [childNode],
      });

      const mapped = protocolNodeToLegacyComment(rootNode, "Crypto", "item-1");
      expect(mapped.humanityVerified).toBe(true);
      expect(mapped.gitcoinVerified).toBe(true);
      expect(mapped.og69Verified).toBe(true);
      expect(mapped.streakDays).toBe(12);
      expect(mapped.reputationUsdc).toBe(45);
      expect(mapped.authorBadges?.map((b) => b.id)).toEqual(["verified_human", "streak_7"]);
      expect(mapped.replyNodes?.[0].gitcoinVerified).toBe(true);
      expect(mapped.replyNodes?.[0].humanityVerified).toBe(false);
      expect(mapped.replyNodes?.[0].streakDays).toBe(4);
      expect(mapped.replyNodes?.[0].authorBadges?.map((b) => b.id)).toEqual(["gitcoin_passport"]);
    });

    it("preserves L1 badges, streak, and PoH flags when TopNews-API has no record for a cross-site commenter", async () => {
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ) as typeof fetch;

      const mapped = protocolNodeToLegacyComment(
        makeCrossNode({
          authorUsername: "embed_visitor",
          authorHumanityVerified: true,
          authorGitcoinVerified: true,
          authorOg69Verified: false,
          authorStreakDays: 9,
          authorReputationUsdc: 25,
          authorBadges: [
            {
              id: "verified_human",
              emoji: "🖐️",
              name: "Humanity Verified",
              description: "Hand scan verified on L1",
            },
            {
              id: "gitcoin_passport",
              emoji: "🪪",
              name: "Gitcoin Passport",
              description: "Score 20+ on L1",
            },
          ],
        }),
        "Crypto",
        "item-2",
      );

      const [enriched] = await enrichCommentsWithAuthors([mapped], true);
      expect(enriched.humanityVerified).toBe(true);
      expect(enriched.gitcoinVerified).toBe(true);
      expect(enriched.og69Verified).toBe(false);
      expect(enriched.streakDays).toBe(9);
      expect(enriched.reputationUsdc).toBe(25);
      expect(enriched.authorBadges?.map((b) => b.id)).toEqual([
        "verified_human",
        "gitcoin_passport",
      ]);
    });

    it("merges TopNews-API and L1 badges, streak, and PoH flags without duplicates when both have data", async () => {
      const ownerWallet = "So11111111111111111111111111111111111111112";
      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            [ownerWallet]: {
              username: "dual_user",
              reputationUsdc: 120,
              og69Verified: true,
              humanityVerified: true,
              gitcoinVerified: false,
              streakDays: 5,
              badges: [
                {
                  id: "verified_human",
                  emoji: "🖐️",
                  name: "Humanity Verified (TopNews)",
                  description: "Local TopNews entry preferred",
                },
                {
                  id: "og69_holder",
                  emoji: "👑",
                  name: "OG69 Holder",
                  description: "Verified NFT holder",
                },
              ],
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ) as typeof fetch;

      const reply = makeCrossNode({
        id: "proto_reply_merge",
        parentId: "proto_root_merge",
        authorWallet: ownerWallet,
        authorOwnerWallet: ownerWallet,
        authorUsername: "dual_user",
        authorGitcoinVerified: true,
        authorStreakDays: 11,
        authorBadges: [
          {
            id: "gitcoin_passport",
            emoji: "🪪",
            name: "Gitcoin Passport",
            description: "Verified on L1",
          },
        ],
      });

      const root = makeCrossNode({
        id: "proto_root_merge",
        authorWallet: ownerWallet,
        authorOwnerWallet: ownerWallet,
        authorUsername: "dual_user",
        authorHumanityVerified: false,
        authorGitcoinVerified: true,
        authorOg69Verified: false,
        authorStreakDays: 14,
        authorReputationUsdc: 30,
        authorBadges: [
          {
            id: "humanity_verified",
            emoji: "🖐️",
            name: "Humanity Verified (L1 alias)",
            description: "Should deduplicate against verified_human",
          },
          {
            id: "og69_holder",
            emoji: "👑",
            name: "OG69 Holder (L1 dup)",
            description: "Should deduplicate against TopNews entry",
          },
          {
            id: "gitcoin_passport",
            emoji: "🪪",
            name: "Gitcoin Passport",
            description: "Extra L1 badge should be appended",
          },
        ],
        replies: [reply],
      });

      const mapped = protocolNodeToLegacyComment(root, "Crypto", "item-3");
      const [enriched] = await enrichCommentsWithAuthors([mapped], true);

      expect(enriched.reputationUsdc).toBe(120);
      expect(enriched.og69Verified).toBe(true);
      expect(enriched.humanityVerified).toBe(true);
      expect(enriched.gitcoinVerified).toBe(true);
      expect(enriched.streakDays).toBe(14);
      expect(enriched.authorBadges).toEqual([
        {
          id: "verified_human",
          emoji: "🖐️",
          name: "Humanity Verified (TopNews)",
          description: "Local TopNews entry preferred",
        },
        {
          id: "og69_holder",
          emoji: "👑",
          name: "OG69 Holder",
          description: "Verified NFT holder",
        },
        {
          id: "gitcoin_passport",
          emoji: "🪪",
          name: "Gitcoin Passport",
          description: "Extra L1 badge should be appended",
        },
      ]);

      const enrichedReply = enriched.replyNodes?.[0];
      expect(enrichedReply?.humanityVerified).toBe(true);
      expect(enrichedReply?.gitcoinVerified).toBe(true);
      expect(enrichedReply?.og69Verified).toBe(true);
      expect(enrichedReply?.streakDays).toBe(11);
      expect(enrichedReply?.authorBadges?.map((b) => b.id)).toEqual([
        "verified_human",
        "og69_holder",
        "gitcoin_passport",
      ]);
    });
  });
});
