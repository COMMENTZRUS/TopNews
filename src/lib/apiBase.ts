/**
 * Railway API origin (no trailing slash). Used as the Vite proxy target; avoid calling
 * this from the browser in production or the host must send CORS for your web origin.
 */
export const CANONICAL_PROD_API_ORIGIN = "https://topnews-api-production.up.railway.app";

/**
 * Production browser base path — same-origin so Vercel can reverse-proxy to Railway
 * without CORS (see vercel.json). Override with absolute `VITE_API_BASE_URL` if the API
 * already allows your origin.
 */
const PRODUCTION_BROWSER_API_BASE = "/api/topnews";

/** TopNews API base URL for fetch (no trailing slash). */
export function getApiBase(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return String(fromEnv).replace(/\/$/, "");
  }
  if (import.meta.env.DEV) {
    return "http://localhost:3000";
  }
  return PRODUCTION_BROWSER_API_BASE;
}

export function installApiFetchRewrite(): void {
  // No-op: migration complete, direct API usage only.
}
