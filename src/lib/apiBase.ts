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

export function installApiFetchRewrite(): void {
  // No-op: migration complete, direct API usage only.
}
