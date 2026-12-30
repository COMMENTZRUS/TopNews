// @vitest-environment node
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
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
  headlineTargetUrl,
  isValidCommentId,
  itemThreadTargetUrl,
  loadCustomIndexerOrigin,
  saveCustomIndexerOrigin,
} from "../constants";
import {
  CANONICAL_COMMENT_PROTOCOL_PROGRAM_ID,
  CREATE_PROFILE_DISCRIMINATOR,
  deriveCanonicalProfilePdas,
  ensureOnChainProfile,
  verifyPreparedProfileTransaction,
} from "../profile";
import {
  CANONICAL_FORCE_INCLUDE_INBOX,
  SPL_MEMO_V2_PROGRAM_ID,
  buildClientForceIncludeTransaction,
  ingestVerifiedRecord,
  validateForceIncludeTransaction,
  validatePreparedForceInclude,
} from "../../../components/commentProtocol/ForceIncludeWatchdogBar";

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
      const directives = Object.fromEntries(
        csp
          .split(";")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => {
            const idx = part.indexOf(" ");
            return idx === -1 ? [part, ""] : [part.slice(0, idx), part.slice(idx + 1)];
          }),
      );
      expect(directives["script-src"]).not.toContain("'unsafe-inline'");
      expect(directives["style-src"]).toContain("'unsafe-inline'");
      expect(directives["connect-src"]).not.toContain("http://localhost:*");
      expect(directives["connect-src"]).not.toContain("http://127.0.0.1:*");

      for (const requiredToken of [
        "default-src 'self'",
        "https://auth.privy.io",
        "https://*.privy.io",
        "https://*.rpc.privy.systems",
        "wss://*.rpc.privy.systems",
        "https://api.web3modal.org",
        "https://fonts.reown.com",
        "https://keys.coinbase.com",
        "https://rpc.wallet.coinbase.com",
        "https://cca-lite.coinbase.com",
        "https://www.walletlink.org",
        "wss://www.walletlink.org",
        "https://secure-mobile.walletconnect.com",
        "https://secure-mobile.walletconnect.org",
        "https://challenges.cloudflare.com",
        "https://js.hcaptcha.com",
        "https://hcaptcha.com",
        "https://*.hcaptcha.com",
        "https://js.stripe.com",
        "https://www.clarity.ms",
        "https://www.googletagmanager.com",
        "https://analytics.google.com",
        "https://*.quiknode.pro",
        "wss://*.quiknode.pro",
        "wss://*.helius-rpc.com",
        "child-src 'self' blob: https://auth.privy.io https://*.privy.io https://challenges.cloudflare.com https://hcaptcha.com https://*.hcaptcha.com https://verify.walletconnect.com https://verify.walletconnect.org https://secure.walletconnect.com https://secure.walletconnect.org",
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
      // M-15 + L-4: Production CSP must NOT allow unsafe-inline scripts, fairtradedata.org in script-src,
      // or localhost SSRF in connect-src (keep fairtradedata.org in connect-src only).
      const scriptSrc = csp.match(/script-src\s+[^;]+/)?.[0] ?? "";
      expect(scriptSrc).not.toContain("'unsafe-inline'");
      expect(scriptSrc).not.toContain("https://fairtradedata.org");
      expect(directives["connect-src"]).toContain("https://fairtradedata.org");
      expect(csp).not.toContain("http://localhost:*");
      expect(csp).not.toContain("http://127.0.0.1:*");

      // M13 + M-2 + Scaling: /boot-(.*).js, /news.css, /assets/(.*), and /sdk/(.*) Cache-Control rules
      // must appear AFTER the generic static extension rule so they override the 24h fallback.
      const headerRules = vercelConfig.headers ?? [];
      const genericStaticIdx = headerRules.findIndex((h) =>
        h.source.includes("(png|jpg|jpeg|webp|svg|gif|ico|css|js|woff2)"),
      );
      const bootJsIdx = headerRules.findIndex((h) => h.source === "/boot-(.*)\\.js");
      const newsCssIdx = headerRules.findIndex((h) => h.source === "/news.css");
      const assetsImmutableIdx = headerRules.findIndex((h) => h.source === "/assets/(.*)");
      const sdkImmutableIdx = headerRules.findIndex((h) => h.source === "/sdk/(.*)");
      expect(genericStaticIdx).toBeGreaterThanOrEqual(0);
      expect(bootJsIdx).toBeGreaterThan(genericStaticIdx);
      expect(newsCssIdx).toBeGreaterThan(genericStaticIdx);
      expect(assetsImmutableIdx).toBeGreaterThan(genericStaticIdx);
      expect(sdkImmutableIdx).toBeGreaterThan(genericStaticIdx);
      expect(
        headerRules[bootJsIdx].headers.find((h) => h.key === "Cache-Control")?.value,
      ).toBe("public, max-age=0, s-maxage=300, must-revalidate");
      expect(
        headerRules[newsCssIdx].headers.find((h) => h.key === "Cache-Control")?.value,
      ).toBe("public, max-age=0, s-maxage=300, must-revalidate");
      expect(
        headerRules[assetsImmutableIdx].headers.some(
          (h) => h.key === "Cache-Control" && h.value.includes("immutable"),
        ),
      ).toBe(true);
      expect(
        headerRules[sdkImmutableIdx].headers.some(
          (h) => h.key === "Cache-Control" && h.value.includes("immutable"),
        ),
      ).toBe(true);

      // M12: /api/og-item must explicitly override global SPA CSP and set Vary: User-Agent
      const globalRuleIdx = headerRules.findIndex((h) => h.source === "/(.*)");
      const ogItemIdx = headerRules.findIndex((h) => h.source === "/api/og-item");
      expect(ogItemIdx).toBeGreaterThan(globalRuleIdx);
      const ogItemHeaders = headerRules[ogItemIdx].headers;
      expect(
        ogItemHeaders.find((h) => h.key === "Content-Security-Policy")?.value,
      ).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(ogItemHeaders.find((h) => h.key === "Vary")?.value).toBe("User-Agent");

      // L-V3-6: /api/edge-feed and /api/edge-pool must explicitly override catch-all /(.*) CSP
      for (const edgeSource of ["/api/edge-feed", "/api/edge-pool"]) {
        const edgeIdx = headerRules.findIndex((h) => h.source === edgeSource);
        expect(edgeIdx).toBeGreaterThan(globalRuleIdx);
        const edgeHeaders = headerRules[edgeIdx].headers;
        expect(
          edgeHeaders.find((h) => h.key === "Content-Security-Policy")?.value,
        ).toBe("default-src 'none'; sandbox");
        expect(
          edgeHeaders.find((h) => h.key === "X-Content-Type-Options")?.value,
        ).toBe("nosniff");
      }

      // Preserve toptop.network and www.toptop.network 301 permanent redirects
      const redirectHosts = (vercelConfig.redirects ?? [])
        .filter((r) => r.permanent === true && r.destination === "https://topnews.network/:path*")
        .flatMap((r) => (r.has ?? []).filter((h) => h.type === "host").map((h) => h.value));
      expect(redirectHosts).toContain("toptop.network");
      expect(redirectHosts).toContain("www.toptop.network");

      // Scaling: Eliminate /api/topnews/* and /api/comment-protocol/* Vercel double-proxy rewrites
      // (browsers call Railway & Comment Protocol directly via CORS).
      const rewrites = vercelConfig.rewrites ?? [];
      expect(
        rewrites.some(
          (r) =>
            r.source.startsWith("/api/topnews") ||
            r.source.startsWith("/api/comment-protocol"),
        ),
      ).toBe(false);
      expect(
        rewrites.some((r) => r.source === "/(.*)" && r.destination === "/index.html"),
      ).toBe(true);
    });
  });

  describe("index.html CSP + self-hosted FTDP v1.7.0 SRI + Free Compliance Suite & workflow hardening", () => {
    it("externalizes all boot scripts, self-hosts immutable FTDP v1.7.0 snippet with exact sha384 SRI before </head>, skips wallet/admin routes, and configures Free Compliance Suite (H-V3-3, M-4)", () => {
      const indexHtml = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
      // M-15: No inline executable <script> bodies in index.html
      const scriptBodies = Array.from(indexHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))
        .map((m) => m[1].trim())
        .filter((body) => body.length > 0);
      expect(scriptBodies).toEqual([]);

      // H-V3-3: Self-hosted immutable FTDP v1.7.0-r3 snippet under public/sdk/ with exact matching sha384 SRI
      const snippetPath = resolve(process.cwd(), "public/sdk/ftdp-snippet-v1.7.0-r3.js");
      expect(existsSync(snippetPath)).toBe(true);
      const snippetBytes = readFileSync(snippetPath);
      expect(snippetBytes.length).toBeGreaterThan(0);
      const expectedSri = `sha384-${createHash("sha384").update(snippetBytes).digest("base64")}`;

      expect(indexHtml).not.toContain("https://fairtradedata.org/sdk/ftdp-snippet.js");
      const headHtml = indexHtml.split("</head>")[0] ?? "";
      const ftdpTagMatch = headHtml.match(
        /<script\s+[^>]*src="\/sdk\/ftdp-snippet-v1\.7\.0-r3\.js"[^>]*>/,
      );
      expect(ftdpTagMatch).not.toBeNull();
      expect(ftdpTagMatch![0]).toContain(`integrity="${expectedSri}"`);
      expect(ftdpTagMatch![0]).toContain('crossorigin="anonymous"');
      expect(ftdpTagMatch![0]).toContain("defer");
      expect(headHtml).toContain('<script src="/boot-ftdp.js" defer></script>');

      const bootFtdp = readFileSync(resolve(process.cwd(), "public/boot-ftdp.js"), "utf8");
      const autoCaptureMatch = bootFtdp.match(/autoCapture\s*:\s*\{([\s\S]*?)\}/);
      expect(autoCaptureMatch).not.toBeNull();
      const block = autoCaptureMatch![1];
      expect(block).toMatch(/pageViews\s*:\s*true/);
      expect(block).toMatch(/clicks\s*:\s*true/);
      expect(block).toMatch(/scrollDepth\s*:\s*true/);
      expect(block).toMatch(/forms\s*:\s*false/);
      expect(block).toMatch(/cookies\s*:\s*false/);
      expect(bootFtdp).toMatch(/cookieBridge\s*:\s*false/);
      expect(bootFtdp).toMatch(/namespace\s*:\s*"topnews\.network"/);
      expect(bootFtdp).toMatch(/consentFlags\s*:\s*"15"/);
      expect(bootFtdp).toMatch(/plan\s*:\s*"free-community"/);
      expect(bootFtdp).toMatch(/policyVersion\s*:\s*"2026-04"/);
      expect(bootFtdp).toMatch(/jurisdiction\s*:\s*"AUTO"/);
      expect(bootFtdp).toMatch(/defaultListSlug\s*:\s*"default-contacts"/);
      expect(bootFtdp).toMatch(/profile\|admin\|humanity/);
      expect(bootFtdp).toMatch(/messages/);
      expect(bootFtdp).toMatch(/notifications/);
      expect(bootFtdp).toMatch(/user-votes/);
      expect(bootFtdp).toMatch(/crypto-profile-jobs/);
      expect(bootFtdp).toMatch(/setConsent/);
      expect(bootFtdp).toMatch(/pushState/);
      expect(bootFtdp).toMatch(/popstate/);
      expect(bootFtdp).toMatch(/\/v1\/records/);

      // Verify vercel.json CSP allows fairtradedata.org & ftdp-node-production.up.railway.app in connect-src
      const vercelJson = readFileSync(resolve(process.cwd(), "vercel.json"), "utf8");
      expect(vercelJson).toContain("https://fairtradedata.org");
      expect(vercelJson).toContain("https://ftdp-node-production.up.railway.app");
    });

    it("enforces persist-credentials: false on every actions/checkout step in GitHub workflows (L-V3-17)", () => {
      for (const wfFile of [".github/workflows/ci.yml", ".github/workflows/security.yml"]) {
        const yml = readFileSync(resolve(process.cwd(), wfFile), "utf8");
        const checkoutBlocks = yml.split(/-\s+uses:\s*actions\/checkout@/).slice(1);
        expect(checkoutBlocks.length).toBeGreaterThan(0);
        for (const block of checkoutBlocks) {
          const stepSection = block.split(/\n\s+-\s+(?:uses|name):/)[0];
          expect(stepSection).toMatch(/persist-credentials:\s*false/);
        }
      }
    });
  });

  describe("On-chain profile TX strict program allowlist & Anchor discriminator pinning (C2 + M-2)", () => {
    const dummyBlockhash = "11111111111111111111111111111111";
    const programId = new PublicKey(CANONICAL_COMMENT_PROTOCOL_PROGRAM_ID);
    const validCreateProfileData = Buffer.concat([
      Buffer.from(CREATE_PROFILE_DISCRIMINATOR),
      Buffer.from([1, 2, 3, 4]),
    ]);

    it("pins CREATE_PROFILE_DISCRIMINATOR to sha256('global:create_user_profile')[0..8] (H-18)", async () => {
      const hash = await sha256BytesAsync(new TextEncoder().encode("global:create_user_profile"));
      expect(Array.from(CREATE_PROFILE_DISCRIMINATOR)).toEqual(Array.from(hash.slice(0, 8)));
      expect(Array.from(CREATE_PROFILE_DISCRIMINATOR)).toEqual([
        0x09, 0xd6, 0x8e, 0xb8, 0x99, 0x41, 0x32, 0xae,
      ]);

      // Old buggy `global:create_profile` discriminator must be rejected
      const wallet = Keypair.generate().publicKey;
      const [canonicalPda] = deriveCanonicalProfilePdas(wallet, programId);
      const oldDisc = (
        await sha256BytesAsync(new TextEncoder().encode("global:create_profile"))
      ).slice(0, 8);
      const oldDiscTx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash }).add(
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: true },
          ],
          data: Buffer.from(oldDisc),
        }),
      );
      expect(() =>
        verifyPreparedProfileTransaction(oldDiscTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/Disallowed Comment Protocol instruction discriminator/i);
    });

    it("accepts valid allowlisted Comment Protocol create_profile TXs with bounded ComputeBudget", () => {
      const wallet = Keypair.generate().publicKey;
      const [canonicalPda] = deriveCanonicalProfilePdas(wallet, programId);

      const tx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash });
      tx.add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: true },
          ],
          data: validCreateProfileData,
        }),
      );

      expect(() =>
        verifyPreparedProfileTransaction(tx, wallet.toBase58(), canonicalPda),
      ).not.toThrow();
    });

    it("rejects wrong or truncated Anchor instruction discriminators on the canonical program", async () => {
      const wallet = Keypair.generate().publicKey;
      const [canonicalPda] = deriveCanonicalProfilePdas(wallet, programId);

      const truncatedTx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash }).add(
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: true },
          ],
          data: Buffer.from([1, 2, 3, 4]),
        }),
      );
      expect(() =>
        verifyPreparedProfileTransaction(truncatedTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/missing Anchor discriminator/i);

      const wrongDisc = (
        await sha256BytesAsync(new TextEncoder().encode("global:update_config"))
      ).slice(0, 8);
      const wrongDiscTx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash }).add(
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: true },
          ],
          data: Buffer.from(wrongDisc),
        }),
      );
      expect(() =>
        verifyPreparedProfileTransaction(wrongDiscTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/Disallowed Comment Protocol instruction discriminator/i);
    });

    it("ensureOnChainProfile early-returns without accessToken and sends Bearer auth on /prepare", async () => {
      const originalFetch = globalThis.fetch;
      const calls: Array<{ url: string; method?: string; auth?: string }> = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const headers = init?.headers as Record<string, string> | undefined;
        calls.push({ url, method: init?.method, auth: headers?.Authorization });
        if (url.includes("/api/v1/profile/prepare")) {
          return new Response(JSON.stringify({ error: "stop-here" }), { status: 400 });
        }
        return new Response(JSON.stringify({ onChainProfileExists: false, profilePda: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      try {
        const signTransaction = async (tx: Transaction) => tx;
        await ensureOnChainProfile({
          wallet: Keypair.generate().publicKey.toBase58(),
          signTransaction,
          accessToken: null,
        });
        expect(calls).toHaveLength(0);

        await ensureOnChainProfile({
          wallet: Keypair.generate().publicKey.toBase58(),
          signTransaction,
          accessToken: "privy-profile-token-123",
        });
        const prepCall = calls.find((c) => c.url.includes("/api/v1/profile/prepare"));
        expect(prepCall).toBeDefined();
        expect(prepCall?.method).toBe("POST");
        expect(prepCall?.auth).toBe("Bearer privy-profile-token-123");
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("rejects arbitrary non-allowlisted programs (Stake / custom drainer) even when expectedProfilePda is passed", () => {
      const wallet = Keypair.generate().publicKey;
      const [canonicalPda] = deriveCanonicalProfilePdas(wallet, programId);

      const stakeProgramId = new PublicKey("Stake11111111111111111111111111111111111111");
      const stakeTx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash });
      stakeTx.add(
        new TransactionInstruction({
          programId: stakeProgramId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: false },
          ],
          data: Buffer.from([0]),
        }),
      );
      expect(() =>
        verifyPreparedProfileTransaction(stakeTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/Disallowed program/i);

      const drainerProgramId = Keypair.generate().publicKey;
      const drainerTx = new Transaction({ feePayer: wallet, recentBlockhash: dummyBlockhash });
      drainerTx.add(
        new TransactionInstruction({
          programId: drainerProgramId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: true },
            { pubkey: canonicalPda, isSigner: false, isWritable: false },
          ],
          data: Buffer.from([9, 9, 9]),
        }),
      );
      expect(() =>
        verifyPreparedProfileTransaction(drainerTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/Disallowed program/i);
    });

    it("rejects mismatched feePayer, non-canonical PDA, or invalid programId override", () => {
      const wallet = Keypair.generate().publicKey;
      const otherWallet = Keypair.generate().publicKey;
      const [canonicalPda] = deriveCanonicalProfilePdas(wallet, programId);
      const [wrongPda] = deriveCanonicalProfilePdas(otherWallet, programId);

      const validIx = new TransactionInstruction({
        programId,
        keys: [
          { pubkey: wallet, isSigner: true, isWritable: true },
          { pubkey: canonicalPda, isSigner: false, isWritable: true },
        ],
        data: validCreateProfileData,
      });

      const wrongFeePayerTx = new Transaction({
        feePayer: otherWallet,
        recentBlockhash: dummyBlockhash,
      }).add(validIx);
      expect(() =>
        verifyPreparedProfileTransaction(wrongFeePayerTx, wallet.toBase58(), canonicalPda),
      ).toThrow(/fee payer/i);

      const wrongPdaTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(validIx);
      expect(() =>
        verifyPreparedProfileTransaction(wrongPdaTx, wallet.toBase58(), wrongPda),
      ).toThrow(/PDA/i);

      expect(() =>
        verifyPreparedProfileTransaction(wrongPdaTx, wallet.toBase58(), canonicalPda, {
          programId: "not-a-valid-program-id",
        }),
      ).toThrow(/Invalid Comment Protocol program ID/i);
    });
  });

  describe("Force-Include Solana TX validation (C1)", () => {
    const dummyBlockhash = "11111111111111111111111111111111";
    const memoProgramId = new PublicKey(SPL_MEMO_V2_PROGRAM_ID);

    it("accepts valid client-built and bounded ComputeBudget + SPL Memo v2 TXs", () => {
      const wallet = Keypair.generate().publicKey;
      const inbox = Keypair.generate().publicKey;
      const memoText = JSON.stringify({ v: 1, c: "hello force-include" });

      const clientTx = buildClientForceIncludeTransaction({
        feePayer: wallet.toBase58(),
        memoText,
        inboxAddress: inbox.toBase58(),
        recentBlockhash: dummyBlockhash,
      });
      expect(() =>
        validateForceIncludeTransaction(clientTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).not.toThrow();

      // Also verify round-trip after wire deserialization (where feePayer becomes writable)
      const roundTripped = Transaction.from(
        clientTx.serialize({ requireAllSignatures: false, verifySignatures: false }),
      );
      expect(() =>
        validateForceIncludeTransaction(roundTripped, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).not.toThrow();

      const withComputeBudget = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 500_000 }),
        new TransactionInstruction({
          programId: memoProgramId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: false },
            { pubkey: inbox, isSigner: false, isWritable: false },
          ],
          data: Buffer.from(memoText, "utf8"),
        }),
      );
      expect(() =>
        validateForceIncludeTransaction(withComputeBudget, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).not.toThrow();
    });

    it("rejects SOL transfer / drainer instructions, tampered memo, writable non-feePayer, and uncapped priority fees", () => {
      const wallet = Keypair.generate().publicKey;
      const inbox = Keypair.generate().publicKey;
      const attacker = Keypair.generate().publicKey;
      const memoText = "cp:v1:signed-comment-payload";

      const validMemoIx = new TransactionInstruction({
        programId: memoProgramId,
        keys: [
          { pubkey: wallet, isSigner: true, isWritable: false },
          { pubkey: inbox, isSigner: false, isWritable: false },
        ],
        data: Buffer.from(memoText, "utf8"),
      });

      // Smuggled SOL transfer alongside valid memo
      const solDrainTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        SystemProgram.transfer({
          fromPubkey: wallet,
          toPubkey: attacker,
          lamports: 1_000_000_000,
        }),
        validMemoIx,
      );
      expect(() =>
        validateForceIncludeTransaction(solDrainTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).toThrow(/Disallowed program/i);

      // Tampered memo bytes
      const tamperedMemoTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        new TransactionInstruction({
          programId: memoProgramId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: false },
            { pubkey: inbox, isSigner: false, isWritable: false },
          ],
          data: Buffer.from("tampered-memo", "utf8"),
        }),
      );
      expect(() =>
        validateForceIncludeTransaction(tamperedMemoTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).toThrow(/does not match/i);

      // Writable non-feePayer account
      const writableInboxTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        new TransactionInstruction({
          programId: memoProgramId,
          keys: [
            { pubkey: wallet, isSigner: true, isWritable: false },
            { pubkey: inbox, isSigner: false, isWritable: true },
          ],
          data: Buffer.from(memoText, "utf8"),
        }),
      );
      expect(() =>
        validateForceIncludeTransaction(writableInboxTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).toThrow(/Writable non-feePayer/i);

      // Excessive ComputeBudget priority fee
      const highFeeTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000_000 }),
        validMemoIx,
      );
      expect(() =>
        validateForceIncludeTransaction(highFeeTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).toThrow(/Priority fee rate exceeds/i);

      // Excessive ComputeBudget CU limit (> 400_000)
      const highCuTx = new Transaction({
        feePayer: wallet,
        recentBlockhash: dummyBlockhash,
      }).add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }),
        validMemoIx,
      );
      expect(() =>
        validateForceIncludeTransaction(highCuTx, {
          expectedFeePayer: wallet.toBase58(),
          expectedMemoText: memoText,
          expectedInboxAddress: inbox.toBase58(),
        }),
      ).toThrow(/Compute unit limit exceeds/i);
    });

    it("pins canonical inbox, validates memo envelope, recognizes ingestedComments[], and rejects dot itemIds (M-8, L-7, L-9)", () => {
      const validMemo = JSON.stringify({
        p: "comment-protocol",
        v: 1,
        t: "fc",
        app: TOPNEWS_APP_ID,
        id: "a".repeat(64),
        ar: "b".repeat(43),
      });
      expect(() =>
        validatePreparedForceInclude(
          {
            kind: "comment",
            memoProgramId: SPL_MEMO_V2_PROGRAM_ID,
            memoText: validMemo,
            memoBytes: validMemo.length,
            inboxAddress: CANONICAL_FORCE_INCLUDE_INBOX,
          },
          { id: "a".repeat(64) },
        ),
      ).not.toThrow();

      // Reject spoofed inbox address
      expect(() =>
        validatePreparedForceInclude(
          {
            kind: "comment",
            memoProgramId: SPL_MEMO_V2_PROGRAM_ID,
            memoText: validMemo,
            memoBytes: validMemo.length,
            inboxAddress: Keypair.generate().publicKey.toBase58(),
          },
          { id: "a".repeat(64) },
        ),
      ).toThrow(/canonical protocol inbox/i);

      // Reject mismatched record ID in memo
      expect(() =>
        validatePreparedForceInclude(
          {
            kind: "comment",
            memoProgramId: SPL_MEMO_V2_PROGRAM_ID,
            memoText: validMemo,
            memoBytes: validMemo.length,
            inboxAddress: CANONICAL_FORCE_INCLUDE_INBOX,
          },
          { id: "c".repeat(64) },
        ),
      ).toThrow(/does not match expected comment record/i);

      // Reject invalid Arweave TX ID
      const badArMemo = JSON.stringify({
        p: "comment-protocol",
        v: 1,
        t: "fc",
        app: TOPNEWS_APP_ID,
        id: "a".repeat(64),
        ar: "not-valid-arweave",
      });
      expect(() =>
        validatePreparedForceInclude(
          {
            kind: "comment",
            memoProgramId: SPL_MEMO_V2_PROGRAM_ID,
            memoText: badArMemo,
            memoBytes: badArMemo.length,
            inboxAddress: CANONICAL_FORCE_INCLUDE_INBOX,
          },
          { id: "a".repeat(64) },
        ),
      ).toThrow(/invalid Arweave TX ID/i);

      // M-8 & L-V3-7: ingestVerifiedRecord requires exact recordId match and rejects numeric shortcut
      expect(
        ingestVerifiedRecord(
          { ok: true, ingestedComments: ["a".repeat(64)] },
          "a".repeat(64),
        ),
      ).toBe(true);
      expect(
        ingestVerifiedRecord(
          { ok: true, ingestedComments: ["d".repeat(64)] },
          "a".repeat(64),
        ),
      ).toBe(false);
      expect(
        ingestVerifiedRecord(
          { ok: true, ingestedComments: 1 },
          "a".repeat(64),
        ),
      ).toBe(false);
      expect(
        ingestVerifiedRecord(
          { ok: true, ingestedComments: 5 },
          "a".repeat(64),
        ),
      ).toBe(false);

      // L-9: headlineTargetUrl rejects empty, ".", and ".." itemIds
      expect(() => headlineTargetUrl("/crypto", "")).toThrow(/Invalid itemId/i);
      expect(() => headlineTargetUrl("/crypto", ".")).toThrow(/Invalid itemId/i);
      expect(() => headlineTargetUrl("/crypto", "..")).toThrow(/Invalid itemId/i);
      expect(headlineTargetUrl("/crypto", "story-42").id).toBe(
        "https://topnews.network/crypto/headline/story-42",
      );
    });
  });
});
