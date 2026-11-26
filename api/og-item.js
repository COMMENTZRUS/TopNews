const API_ORIGIN = (
  process.env.VITE_DEV_PROXY_TARGET ||
  "https://topnews-api-production.up.railway.app"
).replace(/\/+$/, "");

const PUBLIC_ORIGIN = "https://topnews.network";

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default async function handler(req, res) {
  const id = String(req.query?.id || "").trim();
  const rawPath = String(req.query?.path || "crypto").replace(/^\/+|\/+$/g, "");
  const path = /^[a-z0-9-]+(\/[a-z0-9-]+)?$/i.test(rawPath) ? rawPath : "crypto";
  const canonicalUrl = `${PUBLIC_ORIGIN}/${path}/item/${encodeURIComponent(id)}`;

  let title = "TopNews Network";
  let description = "Community-ranked crypto, AI, and internet news on TopNews Network.";
  let isGated =
    path.toLowerCase() === "a-rich-mans-news" ||
    path.toLowerCase().endsWith("/a-rich-mans-news");

  if (id && !isGated) {
    try {
      const apiRes = await fetch(`${API_ORIGIN}/items/${encodeURIComponent(id)}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (apiRes.status === 401 || apiRes.status === 403) {
        isGated = true;
      } else if (apiRes.ok) {
        const item = await apiRes.json();
        if (item?.category === "a-rich-mans-news") {
          isGated = true;
        } else if (item?.title) {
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
      /* fall back to default site metadata */
    }
  }

  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  const safeUrl = escapeHtml(canonicalUrl);
  const safeImage = `${PUBLIC_ORIGIN}/tpp.png`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy", "default-src 'none'");
  res.setHeader(
    "Cache-Control",
    isGated ? "private, no-store" : "public, s-maxage=300, stale-while-revalidate=3600",
  );
  res.status(200).send(`<!doctype html>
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
