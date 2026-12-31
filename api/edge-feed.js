export const config = {
  runtime: "edge",
};

const DEFAULT_API_ORIGIN = "https://topnews-api-production.up.railway.app";
const ALLOWED_API_ORIGINS = new Set([
  DEFAULT_API_ORIGIN,
  "https://api.topnews.network",
]);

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

const ALLOWED_MODES = new Set(["main", "newest", "ask", "show"]);
const JSON_SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
};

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
  const rawMode = (reqUrl.searchParams.get("mode") || "main").trim().toLowerCase();
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : "main";
  const cat = (reqUrl.searchParams.get("cat") || "").trim();
  const page = Math.max(0, Math.min(5, parseInt(reqUrl.searchParams.get("page") || "0", 10) || 0));
  const limit = Math.max(
    1,
    Math.min(60, parseInt(reqUrl.searchParams.get("limit") || "60", 10) || 60),
  );

  // Never serve or cache NFT-gated board on public edge cache.
  if (cat.toLowerCase() === "a-rich-mans-news") {
    return new Response(JSON.stringify({ error: "Gated category requires authentication" }), {
      status: 403,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (cat && (cat.length > 64 || !/^[a-z0-9-]+$/i.test(cat))) {
    return new Response(JSON.stringify({ error: "Invalid category" }), {
      status: 400,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  }

  const upstreamParams = new URLSearchParams({
    mode,
    page: String(page),
    limit: String(limit),
  });
  if (cat) upstreamParams.set("cat", cat);

  try {
    const upstream = await fetchWithTimeout(
      `${API_ORIGIN}/items/feed?${upstreamParams.toString()}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
      },
      8000,
    );

    if (!upstream.ok) {
      const status = upstream.status >= 300 && upstream.status < 400 ? 502 : upstream.status;
      return new Response(JSON.stringify({ error: "Upstream feed error" }), {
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
      return new Response(JSON.stringify({ error: "Invalid upstream feed content type" }), {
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
      return new Response(JSON.stringify({ error: "Invalid upstream feed JSON" }), {
        status: 502,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
        },
      });
    }

    const upstreamCache = (upstream.headers.get("cache-control") || "").toLowerCase();
    const countsIncomplete =
      upstream.headers.get("x-feed-counts-complete") === "0" ||
      upstreamCache.includes("no-store") ||
      upstreamCache.includes("private");

    if (countsIncomplete) {
      return new Response(body, {
        status: 200,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "Cache-Control": "no-store",
          "X-Feed-Counts-Complete": "0",
        },
      });
    }

    return new Response(body, {
      status: 200,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=15",
        "CDN-Cache-Control": "public, s-maxage=5, stale-while-revalidate=15",
        "Vercel-CDN-Cache-Control": "public, s-maxage=5, stale-while-revalidate=15",
        "X-Feed-Counts-Complete": "1",
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Feed temporarily unavailable" }), {
      status: 504,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  }
}
