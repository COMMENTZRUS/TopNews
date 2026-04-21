const DEFAULT_API_BASE_URL = "https://toptop-api-facbf95cbd23.herokuapp.com";

const LEGACY_API_HOSTS = new Set([
  "https://toptop-api-facbf95cbd23.herokuapp.com",
  "https://crypto-api-3-6bf97d4979d1.herokuapp.com",
]);

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const getConfiguredApiBase = () => {
  const rawValue = import.meta.env.VITE_API_BASE_URL;
  if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
    return DEFAULT_API_BASE_URL;
  }

  return trimTrailingSlash(rawValue.trim());
};

const toAbsoluteUrl = (input: RequestInfo | URL) => {
  if (typeof input === "string") {
    return new URL(input, window.location.origin);
  }

  if (input instanceof URL) {
    return input;
  }

  return new URL(input.url, window.location.origin);
};

export const installApiFetchRewrite = () => {
  if (typeof window === "undefined" || typeof window.fetch !== "function") {
    return;
  }

  const apiBase = getConfiguredApiBase();
  const originalFetch = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const requestUrl = toAbsoluteUrl(input);
    const requestOrigin = requestUrl.origin;
    const normalizedLegacyOrigin = trimTrailingSlash(requestOrigin);

    if (LEGACY_API_HOSTS.has(normalizedLegacyOrigin)) {
      const rewritten = `${apiBase}${requestUrl.pathname}${requestUrl.search}${requestUrl.hash}`;
      return originalFetch(rewritten, init);
    }

    return originalFetch(input, init);
  };
};
