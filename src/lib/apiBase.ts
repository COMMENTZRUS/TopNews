/**
 * Direct production TopNews-API origin (CORS allowlists `https://topnews.network` and
 * `https://www.topnews.network` in `TopNews-API/src/main.ts`), avoiding Vercel rewrite
 * double-proxying. Override with `VITE_API_BASE_URL` (e.g. `https://api.topnews.network`)
 * once a custom Railway API domain is provisioned.
 */
const DEFAULT_PRODUCTION_API_BASE = "https://topnews-api-production.up.railway.app";

function stripTrailingSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

/** TopNews API base URL for fetch (no trailing slash). */
export function getApiBase(): string {
  if (import.meta.env.DEV) {
    /** Vite dev server proxies `/api/topnews` → Railway (or `VITE_DEV_PROXY_TARGET`). */
    return "/api/topnews";
  }

  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return stripTrailingSlash(fromEnv.trim());
  }

  return DEFAULT_PRODUCTION_API_BASE;
}
