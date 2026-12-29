const DEFAULT_API_ORIGIN = "https://topnews-api-production.up.railway.app";
const ALLOWED_API_ORIGINS = new Set([
  DEFAULT_API_ORIGIN,
  "https://api.topnews.network",
]);

function resolveApiOrigin() {
  const raw = String(process.env.TOPNEWS_API_ORIGIN || "").trim();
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

const PUBLIC_ORIGIN = "https://topnews.network";
const SAFE_ITEM_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const KNOWN_HUB_PATHS = new Set([
  "crypto",
  "ai",
  "memecoins",
  "podcasts",
  "nft",
  "desci",
  "film",
  "gaming",
  "awesome-news",
  "a-rich-mans-news",
  "brutal-news",
  "denizen/good-books",
  "denizen/open-source-ai",
  "denizen/cool-hardware",
  "denizen/nature",
  "denizen/health-and-fitness",
  "denizen/ai-agriculture",
  "denizen/online-courses",
  "denizen/travel-destinations",
  "degen/dark-ai",
  "degen/robotics",
  "degen/cyberhacks",
  "degen/psychedelia",
  "degen/gangsta-rap",
  "degen/politics",
  "degen/sportsbetting",
  "degen/degen",
]);

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  res.setHeader("Vary", "User-Agent");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).send("Method Not Allowed");
  }

  const rawId = String(req.query?.id || "").trim();
  const id = SAFE_ITEM_ID_RE.test(rawId) ? rawId : "";
  const rawPath = String(req.query?.path || "crypto")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
  const path = KNOWN_HUB_PATHS.has(rawPath) ? rawPath : "crypto";
  const canonicalUrl = id
    ? `${PUBLIC_ORIGIN}/${path}/item/${encodeURIComponent(id)}`
    : `${PUBLIC_ORIGIN}/${path}`;

  let title = "TopNews Network";
  let description = "Community-ranked crypto, AI, and internet news on TopNews Network.";
  let isGated = path === "a-rich-mans-news" || path.endsWith("/a-rich-mans-news");
  let upstreamOk = false;

  if (id && !isGated) {
    try {
      const apiRes = await fetch(`${API_ORIGIN}/items/${encodeURIComponent(id)}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(2500),
      });
      if (apiRes.status === 401 || apiRes.status === 403) {
        isGated = true;
      } else if (apiRes.status === 200) {
        const item = await apiRes.json();
        if (String(item?.category ?? "").trim().toLowerCase() === "a-rich-mans-news") {
          isGated = true;
        } else if (item && typeof item === "object" && item.title) {
          upstreamOk = true;
          const emoji = item.emoji ? `${item.emoji} ` : "";
          title = `${emoji}${item.title} — TopNews Network`;
          const pts = typeof item.points === "number" ? `${item.points} points` : "";
          const author = item.author ? `by ${item.author}` : "";
          const meta = [pts, author].filter(Boolean).join(" · ");
          const snippet = item.text ? String(item.text).slice(0, 160) : "";
          description = [meta, snippet].filter(Boolean).join(" — ") || description;
        }
      }
    } catch {
      /* fall back to default site metadata with no-store */
    }
  }

  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  const safeUrl = escapeHtml(canonicalUrl);
  const safeImage = `${PUBLIC_ORIGIN}/tpp.png`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    isGated
      ? "private, no-store"
      : upstreamOk
        ? "public, s-maxage=300, stale-while-revalidate=3600"
        : "no-store",
  );

  if (method === "HEAD") {
    return res.status(200).end();
  }

  return res.status(200).send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${safeTitle}</title>
    <link rel="canonical" href="${safeUrl}" />
    <meta name="description" content="${safeDesc}" />
    <meta property="og:site_name" content="TopNews Network" />
    <meta property="og:type" content="article" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:url" content="${safeUrl}" />
    <meta property="og:image" content="${safeImage}" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImage}" />
  </head>
  <body>
    <p><a href="${safeUrl}">${safeTitle}</a></p>
  </body>
</html>`);
}
