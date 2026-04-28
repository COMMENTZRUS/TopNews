/** Historical Heroku origins still embedded in older components; rewritten at fetch time. */
const LEGACY_HEROKU_APIS = [
  "https://toptop-api-facbf95cbd23.herokuapp.com",
  "https://crypto-api-3-6bf97d4979d1.herokuapp.com",
] as const;
const FALLBACK_API = LEGACY_HEROKU_APIS[0];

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

function rewriteFromTarget(url: string, from: string, to: string): string | null {
  if (url.startsWith(from)) {
    return `${to}${url.slice(from.length)}`;
  }
  return null;
}

export function installApiFetchRewrite(): void {
  if (typeof window === "undefined") return;
  const target = getApiBase();

  const orig = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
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

    const inferredMethod =
      typeof init?.method === "string"
        ? init.method
        : normalizedInput instanceof Request
          ? normalizedInput.method
          : "GET";
    const method = inferredMethod.toUpperCase();
    const isSafeMethod = method === "GET" || method === "HEAD";
    // Only fail over read requests. Writes must stay on the primary API,
    // otherwise hub category writes can hit legacy servers that do not support them.
    const shouldFailover = target !== FALLBACK_API && isSafeMethod;
    const cloneForRetry =
      shouldFailover && normalizedInput instanceof Request
        ? normalizedInput.clone()
        : normalizedInput;

    try {
      const first = await orig(normalizedInput, init);
      if (
        shouldFailover &&
        first.status >= 500 &&
        typeof normalizedInput === "string"
      ) {
        const fallbackUrl = rewriteFromTarget(normalizedInput, target, FALLBACK_API);
        if (fallbackUrl) return orig(fallbackUrl, init);
      }
      if (
        shouldFailover &&
        first.status >= 500 &&
        normalizedInput instanceof Request &&
        cloneForRetry instanceof Request
      ) {
        const fallbackUrl = rewriteFromTarget(normalizedInput.url, target, FALLBACK_API);
        if (fallbackUrl) return orig(new Request(fallbackUrl, cloneForRetry), init);
      }
      return first;
    } catch (error) {
      if (!shouldFailover) throw error;
      if (typeof normalizedInput === "string") {
        const fallbackUrl = rewriteFromTarget(normalizedInput, target, FALLBACK_API);
        if (fallbackUrl) return orig(fallbackUrl, init);
      }
      if (normalizedInput instanceof Request && cloneForRetry instanceof Request) {
        const fallbackUrl = rewriteFromTarget(normalizedInput.url, target, FALLBACK_API);
        if (fallbackUrl) return orig(new Request(fallbackUrl, cloneForRetry), init);
      }
      throw error;
    }
  };
}
