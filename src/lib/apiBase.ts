/**
 * Production browser base path — same-origin so the host (e.g. Vercel rewrites) can
 * reverse-proxy to Railway without CORS (see vercel.json).
 */
const PRODUCTION_BROWSER_API_BASE = "/api/topnews";

function stripTrailingSlash(s: string): string {
  return s.replace(/\/$/, "");
}

/** TopNews API base URL for fetch (no trailing slash). */
export function getApiBase(): string {
  if (import.meta.env.DEV) {
    /** Vite dev server proxies `/api/topnews` → Railway (or `VITE_DEV_PROXY_TARGET`). */
    return "/api/topnews";
  }

  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    const base = stripTrailingSlash(String(fromEnv));
    // `VITE_API_BASE_URL` is often set to Railway in CI; that triggers browser CORS unless
    // the API allowlists every web origin. Prefer same-origin proxy whenever the env URL
    // is on another origin (production browser only).
    if (
      import.meta.env.PROD &&
      typeof window !== "undefined" &&
      /^https?:\/\//i.test(base)
    ) {
      try {
        if (new URL(base).origin !== window.location.origin) {
          return PRODUCTION_BROWSER_API_BASE;
        }
      } catch {
        /* invalid absolute URL — fall through */
      }
    }
    return base;
  }

  return PRODUCTION_BROWSER_API_BASE;
}
