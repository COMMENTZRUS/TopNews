/** Historical Heroku origin still embedded in older components; rewritten at fetch time. */
const LEGACY_HEROKU_API = "https://toptop-api-facbf95cbd23.herokuapp.com";

const CANONICAL_PROD_API = "https://api.topnews.network";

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
export function installApiFetchRewrite(): void {
  if (typeof window === "undefined") return;
  const target = getApiBase();
  if (target === LEGACY_HEROKU_API) return;

  const orig = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith(LEGACY_HEROKU_API)) {
      return orig(`${target}${input.slice(LEGACY_HEROKU_API.length)}`, init);
    }
    if (input instanceof Request && input.url.startsWith(LEGACY_HEROKU_API)) {
      const next = new Request(
        `${target}${input.url.slice(LEGACY_HEROKU_API.length)}`,
        input,
      );
      return orig(next, init);
    }
    return orig(input, init);
  };
}
