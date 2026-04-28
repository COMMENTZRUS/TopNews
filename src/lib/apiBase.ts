/** Historical Heroku origins still embedded in older components; rewritten at fetch time. */
const LEGACY_HEROKU_APIS = [
  "https://toptop-api-facbf95cbd23.herokuapp.com",
  "https://crypto-api-3-6bf97d4979d1.herokuapp.com",
] as const;

/**
 * Production default API (Railway).
 * Set `VITE_API_BASE_URL` to override when needed.
 */
const CANONICAL_PROD_API = "https://topnews-api-production.up.railway.app";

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

  const orig = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    let normalizedInput: RequestInfo | URL = input;
    if (typeof input === "string") {
      const next = rewriteLegacyUrl(input, target);
      if (next) normalizedInput = next;
    }
    if (input instanceof Request) {
      const next = rewriteLegacyUrl(input.url, target);
      if (next) {
        normalizedInput = new Request(next, input);
      }
    }
    return orig(normalizedInput, init);
  };
}
