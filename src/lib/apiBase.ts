/** Historical Heroku origins still embedded in older components; rewritten at fetch time. */
const LEGACY_HEROKU_APIS = [
  "https://toptop-api-facbf95cbd23.herokuapp.com",
  "https://crypto-api-3-6bf97d4979d1.herokuapp.com",
] as const;

/**
 * Temporary production default while `api.topnews.network` DNS is unstable.
 * Set `VITE_API_BASE_URL` to your Railway URL (or custom domain) to override.
 */
const CANONICAL_PROD_API = "https://toptop-api-facbf95cbd23.herokuapp.com";

/** TopNews API origin (no trailing slash). */
export function getApiBase(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return String(fromEnv).replace(/\/$/, "");
  }
  if (import.meta.env.DEV) {
    return "http://localhost:3000";
  }
  return CANONICAL_PROD_API;
}

/**
 * Rewrites hardcoded legacy Heroku `fetch` URLs to the resolved API base,
 * so older components keep working until every URL uses `getApiBase()`.
 */
function rewriteLegacyUrl(url: string, target: string): string | null {
  for (const legacy of LEGACY_HEROKU_APIS) {
    if (url.startsWith(legacy)) {
      return `${target}${url.slice(legacy.length)}`;
    }
  }
  return null;
}

export function installApiFetchRewrite(): void {
  if (typeof window === "undefined") return;
  const target = getApiBase();
  if (LEGACY_HEROKU_APIS.some((l) => l === target)) return;

  const orig = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string") {
      const next = rewriteLegacyUrl(input, target);
      if (next) return orig(next, init);
    }
    if (input instanceof Request) {
      const next = rewriteLegacyUrl(input.url, target);
      if (next) {
        return orig(new Request(next, input), init);
      }
    }
    return orig(input, init);
  };
}
