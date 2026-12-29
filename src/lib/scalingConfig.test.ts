import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getApiBase } from "./apiBase";
import { getCommentProtocolApiBase } from "./commentProtocol/constants";

describe("Scaling routing & Vercel static/edge config invariants", () => {
  it("eliminates /api/topnews and /api/comment-protocol Vercel rewrites and caches static .js + /sdk assets", () => {
    const vercelPath = path.resolve(__dirname, "../../vercel.json");
    const vercel = JSON.parse(fs.readFileSync(vercelPath, "utf8")) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      rewrites: Array<{ source: string; destination: string }>;
    };

    // Zero double-proxy rewrites for TopNews-API or Comment Protocol
    const proxyRewrites = vercel.rewrites.filter(
      (r) =>
        r.source.startsWith("/api/topnews") || r.source.startsWith("/api/comment-protocol"),
    );
    expect(proxyRewrites).toEqual([]);

    // Static cache regex includes `js`
    const staticHeader = vercel.headers.find((h) => h.source.includes("woff2"));
    expect(staticHeader?.source).toContain("js");

    // Versioned /sdk/* assets receive long-lived immutable caching
    const sdkHeader = vercel.headers.find((h) => h.source === "/sdk/(.*)");
    expect(sdkHeader?.headers.some((h) => h.value.includes("immutable"))).toBe(true);

    // CSP connect-src allows both Railway direct origin and custom api.topnews.network
    const cspHeader = vercel.headers
      .flatMap((h) => h.headers)
      .find((h) => h.key === "Content-Security-Policy");
    expect(cspHeader?.value).toContain("https://topnews-api-production.up.railway.app");
    expect(cspHeader?.value).toContain("https://api.topnews.network");
    expect(cspHeader?.value).toContain("https://www.commentprotocol.com");
  });

  it("raises edge-feed and edge-pool CDN s-maxage headers", () => {
    const edgeFeedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../api/edge-feed.js"),
      "utf8",
    );
    const edgePoolSrc = fs.readFileSync(
      path.resolve(__dirname, "../../api/edge-pool.js"),
      "utf8",
    );
    expect(edgeFeedSrc).toContain("s-maxage=30, stale-while-revalidate=300");
    expect(edgePoolSrc).toContain("s-maxage=60, stale-while-revalidate=600");
    expect(edgePoolSrc).toContain("mergeUnifiedPool");
  });

  it("exports valid API bases without double-proxying in production mode", () => {
    // In Vitest (DEV=true), getApiBase returns dev proxy; verify module exports work cleanly.
    expect(typeof getApiBase()).toBe("string");
    expect(typeof getCommentProtocolApiBase()).toBe("string");

    const apiBaseSrc = fs.readFileSync(path.resolve(__dirname, "./apiBase.ts"), "utf8");
    expect(apiBaseSrc).toContain("https://topnews-api-production.up.railway.app");
    expect(apiBaseSrc).not.toContain('PRODUCTION_BROWSER_API_BASE = "/api/topnews"');

    const cpConstSrc = fs.readFileSync(
      path.resolve(__dirname, "./commentProtocol/constants.ts"),
      "utf8",
    );
    expect(cpConstSrc).toContain('return trimmed || "https://www.commentprotocol.com"');
  });
});
