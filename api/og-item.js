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
  const path = String(req.query?.path || "crypto").replace(/^\/+|\/+$/g, "");
  const canonicalUrl = `${PUBLIC_ORIGIN}/${path}/item/${encodeURIComponent(id)}`;

  let title = "TopNews Network";
  let description = "Community-ranked crypto, AI, and internet news on TopNews Network.";

  if (id) {
    try {
      const apiRes = await fetch(`${API_ORIGIN}/items/${encodeURIComponent(id)}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (apiRes.ok) {
        const item = await apiRes.json();
        if (item?.title) {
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
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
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
