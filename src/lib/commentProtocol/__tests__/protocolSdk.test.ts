// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  TOPNEWS_APP_ID,
  bytesToHex,
  clearWebDelegatedSession,
  computeCommentLeafHash,
  detectMissingWatchdogPosts,
  getOrCreateWebDelegatedSession,
  hexToBytes32,
  isContentAddressedCommentId,
  loadWatchdogPosts,
  recordWatchdogPost,
  removeWatchdogPost,
  sha256BytesAsync,
  sha256HexAsync,
  signWebCommentPayload,
  validateCustomIndexerOrigin,
  verifyCommentLocally,
  verifyMerkleProofLocally,
} from "@commentzrus/protocol-sdk/browser";
import {
  CUSTOM_INDEXER_STORAGE_KEY,
  isValidCommentId,
  itemThreadTargetUrl,
  loadCustomIndexerOrigin,
  saveCustomIndexerOrigin,
} from "../constants";

async function createMockDelegatedSession(ownerId = "did:privy:test-user-1") {
  clearWebDelegatedSession();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        sessionToken: "delegated-session-token-test",
        expiresAt: futureIso,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const session = await getOrCreateWebDelegatedSession(
    async () => "privy-access-token-test",
    ownerId,
    {
      baseUrl: "https://www.commentprotocol.com",
      fetchImpl: mockFetch,
    },
  );
  if (!session) throw new Error("Failed to mint test delegated session");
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

describe("@commentzrus/protocol-sdk/browser integration", () => {
  beforeEach(() => {
    ensureWebStorage();
    clearWebDelegatedSession();
  });

  describe("Ed25519 + RFC-6962 Merkle light verification", () => {
    it("verifies a validly signed comment with RFC-6962 Merkle proof and content-addressed ID", async () => {
      const session = await createMockDelegatedSession();
      const target = itemThreadTargetUrl("/crypto", "item-42");
      const signed = await signWebCommentPayload({
        session,
        target,
        body: "Decentralized verification works in the browser.",
        client: "topnews-web",
      });

      const commentId = await sha256HexAsync(JSON.stringify(signed));
      const cidHash = await sha256HexAsync(`bafy${commentId.slice(0, 16)}`);
      const leafHash = await computeCommentLeafHash({
        id: commentId,
        appId: TOPNEWS_APP_ID,
        targetHash: signed.target_hash,
        cidHash,
        author: signed.author,
      });
      const siblingLeaf = await sha256HexAsync("sibling-comment-leaf");
      const merkleRoot = await computeRfc6962Parent(leafHash, siblingLeaf);

      expect(await verifyMerkleProofLocally(leafHash, 0, [siblingLeaf], merkleRoot)).toBe(true);

      const res = await verifyCommentLocally(
        {
          id: commentId,
          appId: TOPNEWS_APP_ID,
          body: signed.body,
          authorWallet: signed.author,
          parentId: signed.parent,
          targetHash: signed.target_hash,
          cidHash,
          signature: signed.signature,
          nonce: signed.nonce,
          client: signed.client,
          signedCreatedAt: signed.created_at,
          createdAt: signed.created_at,
          merkleRoot,
          leafHash,
          leafIndex: 0,
          merkleProof: [siblingLeaf],
          arweaveTxId: "a".repeat(43),
        },
        { expectedTargetHash: signed.target_hash, appId: TOPNEWS_APP_ID },
      );

      expect(res.status).toBe("verified");
      expect(res.sigValid).toBe(true);
      expect(res.merkleValid).toBe(true);
      expect(res.leafHashValid).toBe(true);
      expect(res.targetHashValid).toBe(true);
      expect(res.arweaveValid).toBe(true);
      expect(res.contentAddressed).toBe(true);
    });

    it("flags tampered body or bad Merkle proof as tampered", async () => {
      const session = await createMockDelegatedSession();
      const target = itemThreadTargetUrl("/ai", "item-99");
      const signed = await signWebCommentPayload({
        session,
        target,
        body: "Original signed body",
        client: "topnews-web",
      });
      const commentId = await sha256HexAsync(JSON.stringify(signed));

      const tamperedBody = await verifyCommentLocally(
        {
          id: commentId,
          appId: TOPNEWS_APP_ID,
          body: "Tampered body by rogue indexer",
          authorWallet: signed.author,
          parentId: signed.parent,
          targetHash: signed.target_hash,
          signature: signed.signature,
          nonce: signed.nonce,
          client: signed.client,
          signedCreatedAt: signed.created_at,
        },
        { expectedTargetHash: signed.target_hash, appId: TOPNEWS_APP_ID },
      );

      expect(tamperedBody.status).toBe("tampered");
      expect(tamperedBody.sigValid).toBe(false);

      const badSibling = "f".repeat(64);
      const fakeRoot = "0".repeat(64);
      const tamperedMerkle = await verifyCommentLocally(
        {
          id: commentId,
          appId: TOPNEWS_APP_ID,
          body: signed.body,
          authorWallet: signed.author,
          parentId: signed.parent,
          targetHash: signed.target_hash,
          signature: signed.signature,
          nonce: signed.nonce,
          client: signed.client,
          signedCreatedAt: signed.created_at,
          merkleRoot: fakeRoot,
          leafHash: "1".repeat(64),
          leafIndex: 0,
          merkleProof: [badSibling],
        },
        { expectedTargetHash: signed.target_hash, appId: TOPNEWS_APP_ID },
      );

      expect(tamperedMerkle.status).toBe("tampered");
      expect(tamperedMerkle.sigValid).toBe(true);
      expect(tamperedMerkle.merkleValid).toBe(false);
    });

    it("classifies records without signature fields as legacy", async () => {
      const res = await verifyCommentLocally({
        id: "cm0abc1234567890legacyid",
        body: "Historical comment before Ed25519 signing",
        createdAt: "2024-01-01T00:00:00.000Z",
      });

      expect(res.status).toBe("legacy");
      expect(res.sigValid).toBeNull();
      expect(res.contentAddressed).toBe(false);
    });
  });

  describe("Comment ID validation (64-char hex + legacy CUIDs)", () => {
    it("accepts 64-char lowercase hex content-addressed IDs and legacy CUIDs/ObjectIds", () => {
      const contentAddressedId = "a".repeat(64);
      const legacyCuid = "cm4xyz9876543210abcdef123";
      const legacyMongoId = "65f1a2b3c4d5e6f708192a3b";

      expect(isContentAddressedCommentId(contentAddressedId)).toBe(true);
      expect(isValidCommentId(contentAddressedId)).toBe(true);

      expect(isContentAddressedCommentId(legacyCuid)).toBe(false);
      expect(isValidCommentId(legacyCuid)).toBe(true);
      expect(isValidCommentId(legacyMongoId)).toBe(true);

      expect(isValidCommentId("")).toBe(false);
      expect(isValidCommentId("../escape")).toBe(false);
      expect(isValidCommentId("id with spaces")).toBe(false);
      expect(isValidCommentId(null)).toBe(false);
    });
  });

  describe("Custom indexer origin validation", () => {
    it("allows https:// and http://localhost:8787 and rejects insecure/private origins", () => {
      expect(
        validateCustomIndexerOrigin("https://indexer.example.com/path", {
          allowDevLocalhost: true,
        }),
      ).toBe("https://indexer.example.com");
      expect(
        validateCustomIndexerOrigin("http://localhost:8787/", {
          allowDevLocalhost: true,
        }),
      ).toBe("http://localhost:8787");
      expect(
        validateCustomIndexerOrigin("http://evil.com", {
          allowDevLocalhost: true,
        }),
      ).toBeNull();
      expect(
        validateCustomIndexerOrigin("https://192.168.1.10:8443", {
          allowDevLocalhost: true,
        }),
      ).toBeNull();
      expect(
        validateCustomIndexerOrigin("https://user:pass@indexer.example.com", {
          allowDevLocalhost: true,
        }),
      ).toBeNull();

      expect(saveCustomIndexerOrigin("https://indexer.example.com/api")).toBe(
        "https://indexer.example.com",
      );
      expect(loadCustomIndexerOrigin()).toBe("https://indexer.example.com");

      expect(saveCustomIndexerOrigin("http://localhost:8787")).toBe("http://localhost:8787");
      expect(loadCustomIndexerOrigin()).toBe("http://localhost:8787");

      expect(() => saveCustomIndexerOrigin("http://evil.com")).toThrow();

      // Tampered localStorage value is ignored safely
      window.localStorage.setItem(CUSTOM_INDEXER_STORAGE_KEY, "http://evil.com");
      expect(loadCustomIndexerOrigin()).toBeNull();

      expect(saveCustomIndexerOrigin("")).toBeNull();
      expect(loadCustomIndexerOrigin()).toBeNull();
    });
  });

  describe("Watchdog missing-post detection", () => {
    it("records signed posts and flags comments omitted by the indexer after grace period", async () => {
      const session = await createMockDelegatedSession();
      const target = itemThreadTargetUrl("/crypto", "item-watchdog");
      const signedA = await signWebCommentPayload({
        session,
        target,
        body: "Visible comment",
        client: "topnews-web",
      });
      const signedB = await signWebCommentPayload({
        session,
        target,
        body: "Silently censored comment",
        client: "topnews-web",
      });

      const baseNow = Date.now();
      await recordWatchdogPost({
        id: "comment-visible-1",
        targetHash: signedA.target_hash,
        pathPrefix: "/crypto",
        itemId: "item-watchdog",
        bodyPreview: signedA.body,
        postedAt: baseNow - 30_000,
        signedComment: signedA,
      });
      await recordWatchdogPost({
        id: "comment-missing-2",
        targetHash: signedB.target_hash,
        pathPrefix: "/crypto",
        itemId: "item-watchdog",
        bodyPreview: signedB.body,
        postedAt: baseNow - 30_000,
        signedComment: signedB,
      });

      const stored = await loadWatchdogPosts({ nowMs: baseNow });
      expect(stored).toHaveLength(2);

      const missing = detectMissingWatchdogPosts(stored, ["comment-visible-1"], {
        targetHash: signedB.target_hash,
        gracePeriodMs: 10_000,
        nowMs: baseNow,
      });
      expect(missing.map((m) => m.id)).toEqual(["comment-missing-2"]);

      // Respects grace period for freshly posted comments
      const withinGrace = detectMissingWatchdogPosts(stored, ["comment-visible-1"], {
        targetHash: signedB.target_hash,
        gracePeriodMs: 60_000,
        nowMs: baseNow,
      });
      expect(withinGrace).toEqual([]);

      const afterRemove = await removeWatchdogPost("comment-missing-2");
      expect(afterRemove.map((r) => r.id)).toEqual(["comment-visible-1"]);
    });
  });

  describe("vercel.json enforced CSP, redirects, and rewrites", () => {
    it("enforces Content-Security-Policy (no Report-Only) and preserves redirects + API rewrites", () => {
      const vercelPath = resolve(process.cwd(), "vercel.json");
      const vercelConfig = JSON.parse(readFileSync(vercelPath, "utf8")) as {
        redirects?: Array<{
          source: string;
          has?: Array<{ type: string; value: string }>;
          destination: string;
          permanent?: boolean;
        }>;
        headers?: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
        rewrites?: Array<{
          source: string;
          destination: string;
        }>;
      };

      const allHeaders = (vercelConfig.headers ?? []).flatMap((h) => h.headers);
      expect(
        allHeaders.some((h) => h.key.toLowerCase() === "content-security-policy-report-only"),
      ).toBe(false);

      const globalRule = (vercelConfig.headers ?? []).find((h) => h.source === "/(.*)");
      const cspHeader = globalRule?.headers.find((h) => h.key === "Content-Security-Policy");
      expect(cspHeader).toBeDefined();

      const csp = cspHeader!.value;
      for (const requiredToken of [
        "default-src 'self'",
        "https://auth.privy.io",
        "https://*.privy.io",
        "https://*.rpc.privy.systems",
        "https://challenges.cloudflare.com",
        "https://js.stripe.com",
        "https://www.clarity.ms",
        "https://www.googletagmanager.com",
        "https://fairtradedata.org",
        "https://arweave.net",
        "https://upload.ardrive.io",
        "https://panorama.market",
        "https://api.opensea.io",
        "https://cdn.jsdelivr.net",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'self'",
      ]) {
        expect(csp).toContain(requiredToken);
      }

      // Preserve toptop.network and www.toptop.network 301 permanent redirects
      const redirectHosts = (vercelConfig.redirects ?? [])
        .filter((r) => r.permanent === true && r.destination === "https://topnews.network/:path*")
        .flatMap((r) => (r.has ?? []).filter((h) => h.type === "host").map((h) => h.value));
      expect(redirectHosts).toContain("toptop.network");
      expect(redirectHosts).toContain("www.toptop.network");

      // Preserve /api/topnews/* and /api/comment-protocol/* rewrites
      const rewrites = vercelConfig.rewrites ?? [];
      expect(
        rewrites.some(
          (r) =>
            r.source === "/api/topnews/:path*" &&
            r.destination === "https://topnews-api-production.up.railway.app/:path*",
        ),
      ).toBe(true);
      expect(
        rewrites.some(
          (r) =>
            r.source === "/api/comment-protocol/api/v1/:path*" &&
            r.destination === "https://www.commentprotocol.com/api/v1/:path*",
        ),
      ).toBe(true);
      expect(
        rewrites.some(
          (r) =>
            r.source === "/api/comment-protocol/api/pools/:path*" &&
            r.destination === "https://www.commentprotocol.com/api/pools/:path*",
        ),
      ).toBe(true);
      expect(
        rewrites.some(
          (r) =>
            r.source === "/api/comment-protocol/api/wallets/:path*" &&
            r.destination === "https://www.commentprotocol.com/api/wallets/:path*",
        ),
      ).toBe(true);
    });
  });
});
