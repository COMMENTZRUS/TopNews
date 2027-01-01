export const config = {
  runtime: "edge",
};

const DEFAULT_API_ORIGIN = "https://topnews-api-production.up.railway.app";
const ALLOWED_API_ORIGINS = new Set([
  DEFAULT_API_ORIGIN,
  "https://api.topnews.network",
]);
const COMMENT_PROTOCOL_ORIGIN = "https://www.commentprotocol.com";

function resolveApiOrigin() {
  const raw =
    typeof process !== "undefined" ? String(process.env?.TOPNEWS_API_ORIGIN || "").trim() : "";
  if (!raw) return DEFAULT_API_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname !== "/" && parsed.pathname !== "") ||
      parsed.search ||
      parsed.hash
    ) {
      return DEFAULT_API_ORIGIN;
    }
    const normalized = parsed.origin.replace(/\/+$/, "");
    return ALLOWED_API_ORIGINS.has(normalized) ? normalized : DEFAULT_API_ORIGIN;
  } catch {
    return DEFAULT_API_ORIGIN;
  }
}

const API_ORIGIN = resolveApiOrigin();
const JSON_SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
};
const CDN_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=600",
  "CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
  "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
};
const ROLLOVER_CDN_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=10, s-maxage=10, stale-while-revalidate=20",
  "CDN-Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
  "Vercel-CDN-Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
};

/**
 * Use short CDN TTLs around the 08:00 UTC (3:00 AM EST) nightly drip cutoff
 * (`07:55-08:15 UTC`) so updated post-drip balances propagate within seconds.
 */
function getPoolCdnCacheHeaders(now = new Date()) {
  const h = now.getUTCHours();
  const m = now.getUTCMinutes();
  if ((h === 7 && m >= 55) || (h === 8 && m < 15)) {
    return ROLLOVER_CDN_CACHE_HEADERS;
  }
  return CDN_CACHE_HEADERS;
}
const PARTIAL_NO_CACHE_HEADERS = {
  "Cache-Control": "no-store",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "X-Pool-Partial": "1",
};
const CATEGORY_PATH_PREFIX = {
  crypto: "/crypto",
  ai: "/ai",
  memecoins: "/memecoins",
  podcasts: "/podcasts",
  nft: "/nft",
  desci: "/desci",
  film: "/film",
  gaming: "/gaming",
  "awesome-news": "/awesome-news",
  "a-rich-mans-news": "/a-rich-mans-news",
  "brutal-news": "/brutal-news",
  "good-books": "/denizen/good-books",
  "open-source-ai": "/denizen/open-source-ai",
  "cool-hardware": "/denizen/cool-hardware",
  nature: "/denizen/nature",
  "health-and-fitness": "/denizen/health-and-fitness",
  "ai-agriculture": "/denizen/ai-agriculture",
  "online-courses": "/denizen/online-courses",
  "travel-destinations": "/denizen/travel-destinations",
  "dark-ai": "/degen/dark-ai",
  robotics: "/degen/robotics",
  cyberhacks: "/degen/cyberhacks",
  psychedelia: "/degen/psychedelia",
  "gangsta-rap": "/degen/gangsta-rap",
  politics: "/degen/politics",
  sportsbetting: "/degen/sportsbetting",
  degen: "/degen/degen",
};

function resolveCategoryPathPrefix(categoryKey) {
  const clean = String(categoryKey || "").trim().toLowerCase();
  return CATEGORY_PATH_PREFIX[clean] || `/${clean}`;
}

function safeBigInt(val) {
  try {
    if (typeof val === "bigint") return val;
    if (typeof val === "number" && Number.isFinite(val)) return BigInt(Math.trunc(val));
    if (typeof val === "string" && /^-?\d+$/.test(val.trim())) return BigInt(val.trim());
  } catch {
    /* ignore */
  }
  return 0n;
}

function mergeUnifiedPool(l1Json, legacyJson, categoryKey, boardTitle) {
  const p = l1Json.pool;
  const legP = legacyJson?.pool;
  const solBal = safeBigInt(p.solanaBalanceMicroUsdc) + safeBigInt(legP?.solanaBalanceMicroUsdc);
  const ethBal = safeBigInt(p.ethBalanceMicroUsdc) + safeBigInt(legP?.ethBalanceMicroUsdc);
  const totalBal = solBal + ethBal;
  const bps = p.dailyDistributionBps || 100;
  const dailyPayout = (totalBal * safeBigInt(bps || 100)) / 10_000n;
  const topN = Math.max(1, Number(p.topN) || Number(legP?.topN) || 30);
  const usingL1Leaderboard = Array.isArray(l1Json.leaderboard) && l1Json.leaderboard.length > 0;
  const rawLeaderboard = usingL1Leaderboard
    ? l1Json.leaderboard.map((r) => ({
        rank: r.rank,
        userId: r.userId,
        username: r.username || String(r.userId || "").slice(0, 8),
        og69Verified: Boolean(r.og69Verified),
        reputationUsdc: r.reputationUsdc ?? 0,
        score: r.score,
        postCount: r.postCount ?? 0,
        commentCount: r.commentCount,
        shareBps: r.shareBps,
        projectedDailyMicroUsdc: r.projectedDailyMicroUsdc,
      }))
    : legacyJson?.leaderboard ?? [];

  const slots = BigInt(topN);
  const perSlot = dailyPayout > 0n ? dailyPayout / slots : 0n;
  const eligibleCount = Math.min(rawLeaderboard.length, topN);
  const dust = eligibleCount === topN && perSlot > 0n ? dailyPayout - perSlot * slots : 0n;
  const leaderboard = rawLeaderboard.map((entry, idx) => ({
    ...entry,
    projectedDailyMicroUsdc:
      idx < topN && perSlot > 0n ? (idx === 0 ? perSlot + dust : perSlot).toString() : "0",
  }));

  const recentDonations = Array.isArray(l1Json.recentDonations)
    ? l1Json.recentDonations.map((d) => ({
        id: d.id,
        chain: d.chain,
        donorAddress: d.donorAddress,
        donorUsername: d.donorUsername,
        totalMicroUsdc: d.amountMicroUsdc,
        poolMicroUsdc: d.amountMicroUsdc,
        protocolFeeMicroUsdc: "0",
        txHash: d.txHash,
        createdAt: d.createdAt,
      }))
    : [];

  const mergedDistsById = new Map();
  for (const row of [
    ...(Array.isArray(l1Json.recentDistributions) ? l1Json.recentDistributions : []),
    ...(Array.isArray(legacyJson?.recentDistributions) ? legacyJson.recentDistributions : []),
  ]) {
    if (row && row.id && !mergedDistsById.has(row.id)) {
      mergedDistsById.set(row.id, row);
    }
  }
  const recentDistributions = Array.from(mergedDistsById.values())
    .sort((a, b) => {
      const epochCmp = String(b.epochDate || "").localeCompare(String(a.epochDate || ""));
      if (epochCmp !== 0) return epochCmp;
      return (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0);
    })
    .slice(0, 10);

  return {
    dataSource: "l1",
    data: {
      pool: {
        id: p.id,
        categoryKey,
        label: p.label || boardTitle || categoryKey,
        pathPrefix: legP?.pathPrefix ?? resolveCategoryPathPrefix(categoryKey),
        dailyDistributionBps: bps,
        topN,
        poolShareBps: p.poolShareBps ?? 9650,
        protocolFeeBps: p.protocolFeeBps ?? 350,
        solanaBalanceMicroUsdc: solBal.toString(),
        ethBalanceMicroUsdc: ethBal.toString(),
        totalBalanceMicroUsdc: totalBal.toString(),
        dailyPayoutMicroUsdc: dailyPayout.toString(),
        totalDonatedMicroUsdc: (
          safeBigInt(p.totalDonatedMicroUsdc) + safeBigInt(legP?.totalDonatedMicroUsdc)
        ).toString(),
        totalProtocolFeeMicroUsdc: legP?.totalProtocolFeeMicroUsdc ?? "0",
        totalDistributedMicroUsdc: (
          safeBigInt(p.totalDistributedMicroUsdc) + safeBigInt(legP?.totalDistributedMicroUsdc)
        ).toString(),
        minActivationMicroUsdc: p.minActivationMicroUsdc ?? "1000000",
        solanaSplitterProgramId: p.solanaSplitterProgramId ?? legP?.solanaSplitterProgramId ?? null,
        solanaSplitterPda: p.solanaSplitterPda ?? legP?.solanaSplitterPda ?? null,
        solanaVaultAta:
          (p.solanaSplitterPda ? p.solanaDepositAta ?? p.solanaSplitterVaultAta ?? null : null) ??
          legP?.solanaVaultAta ??
          legP?.solanaSplitterVaultAta ??
          null,
        solanaSplitterVaultAta:
          p.solanaSplitterVaultAta ??
          (p.solanaSplitterPda ? p.solanaDepositAta ?? null : null) ??
          legP?.solanaSplitterVaultAta ??
          legP?.solanaVaultAta ??
          null,
        solanaReserveAddress:
          p.solanaReserveAddress ?? p.solanaDepositOwner ?? legP?.solanaReserveAddress ?? null,
        solanaRevenueAddress: p.solanaRevenueAddress ?? legP?.solanaRevenueAddress ?? null,
        solanaUsdcMint: p.solanaUsdcMint ?? legP?.solanaUsdcMint,
        ethReserveAddress:
          p.ethReserveAddress ?? p.ethDepositAddress ?? legP?.ethReserveAddress ?? null,
        ethRevenueAddress: p.ethRevenueAddress ?? legP?.ethRevenueAddress ?? null,
        ethereumUsdcContract: p.ethUsdcAddress ?? legP?.ethereumUsdcContract,
      },
      epochDate: l1Json.epochDate ?? legacyJson?.epochDate ?? "",
      leaderboard,
      recentDonations,
      recentDistributions,
      me: null,
    },
  };
}

function fetchWithTimeout(url, init, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, {
    ...init,
    // Vercel Edge Runtime (workerd) only supports "manual" | "follow" (throws on "error").
    // Combined with `!upstream.ok`, "manual" blocks all 3xx redirects without following them.
    redirect: "manual",
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));
}

export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: {
        ...JSON_SECURITY_HEADERS,
        Allow: "GET, HEAD",
        "Cache-Control": "no-store",
      },
    });
  }

  const reqUrl = new URL(req.url);
  const cat = (reqUrl.searchParams.get("cat") || "").trim();
  const unified = reqUrl.searchParams.get("unified") === "1";
  const label = (reqUrl.searchParams.get("label") || cat).trim().slice(0, 64);

  if (!cat || cat.length > 64 || !/^[a-z0-9-]+$/i.test(cat)) {
    return new Response(JSON.stringify({ error: "Invalid category" }), {
      status: 400,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  }

  if (cat.toLowerCase() === "a-rich-mans-news") {
    return new Response(JSON.stringify({ error: "Gated category requires authentication" }), {
      status: 403,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "private, no-store",
      },
    });
  }

  try {
    if (unified) {
      const topicKey = `topnews:${cat.toLowerCase()}`;
      const [l1Res, legacyRes] = await Promise.all([
        fetchWithTimeout(
          `${COMMENT_PROTOCOL_ORIGIN}/api/pools/board/${encodeURIComponent(topicKey)}?label=${encodeURIComponent(label)}`,
          {
            method: "GET",
            headers: { Accept: "application/json" },
          },
          8000,
        ).catch(() => null),
        fetchWithTimeout(
          `${API_ORIGIN}/pools/${encodeURIComponent(cat)}`,
          {
            method: "GET",
            headers: { Accept: "application/json" },
          },
          8000,
        ).catch(() => null),
      ]);

      const l1Json = l1Res?.ok ? await l1Res.json().catch(() => null) : null;
      const legacyJson = legacyRes?.ok ? await legacyRes.json().catch(() => null) : null;
      const l1Cache = (l1Res?.headers?.get?.("cache-control") || "").toLowerCase();
      const legacyCache = (legacyRes?.headers?.get?.("cache-control") || "").toLowerCase();
      const upstreamNoStore =
        l1Cache.includes("private") ||
        l1Cache.includes("no-store") ||
        legacyCache.includes("private") ||
        legacyCache.includes("no-store");
      const isPartial = !l1Json?.pool || !legacyJson?.pool;
      const cacheHeaders = isPartial
        ? PARTIAL_NO_CACHE_HEADERS
        : upstreamNoStore
          ? {
              "Cache-Control": "no-store",
              "CDN-Cache-Control": "no-store",
              "Vercel-CDN-Cache-Control": "no-store",
            }
          : getPoolCdnCacheHeaders();

      if (l1Json?.pool) {
        const payload = mergeUnifiedPool(l1Json, legacyJson, cat, label);
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: {
            ...JSON_SECURITY_HEADERS,
            ...cacheHeaders,
          },
        });
      }
      if (legacyJson?.pool) {
        return new Response(JSON.stringify({ dataSource: "legacy", data: legacyJson }), {
          status: 200,
          headers: {
            ...JSON_SECURITY_HEADERS,
            ...PARTIAL_NO_CACHE_HEADERS,
          },
        });
      }
      return new Response(JSON.stringify({ error: "Upstream pool error" }), {
        status: 502,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
        },
      });
    }

    const upstream = await fetchWithTimeout(
      `${API_ORIGIN}/pools/${encodeURIComponent(cat)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
      },
      8000,
    );

    if (!upstream.ok) {
      const status = upstream.status >= 300 && upstream.status < 400 ? 502 : upstream.status;
      return new Response(JSON.stringify({ error: "Upstream pool error" }), {
        status,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
        },
      });
    }

    const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
    const body = await upstream.text();
    if (!contentType.includes("application/json")) {
      return new Response(JSON.stringify({ error: "Invalid upstream pool content type" }), {
        status: 502,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
        },
      });
    }
    try {
      JSON.parse(body);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid upstream pool JSON" }), {
        status: 502,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
        },
      });
    }

    const upstreamCache = (upstream.headers.get("cache-control") || "").toLowerCase();
    const isPrivateOrNoStore =
      upstreamCache.includes("private") || upstreamCache.includes("no-store");
    return new Response(body, {
      status: 200,
      headers: {
        ...JSON_SECURITY_HEADERS,
        ...(isPrivateOrNoStore
          ? {
              "Cache-Control": upstreamCache.includes("private")
                ? "private, no-store"
                : "no-store",
              "CDN-Cache-Control": "no-store",
              "Vercel-CDN-Cache-Control": "no-store",
            }
          : getPoolCdnCacheHeaders()),
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Pool temporarily unavailable" }), {
      status: 504,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  }
}
