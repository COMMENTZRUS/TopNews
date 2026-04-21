/**
 * Privy app ID from Vite build env. Supports both Vite (`VITE_*`) and common
 * deployment naming (`NEXT_PUBLIC_*`) so Vercel can reuse the same variable
 * as Next.js apps (e.g. comment-protocol).
 *
 * VITE_PRIVY_APP_ID wins over NEXT_PUBLIC_PRIVY_APP_ID when both are set
 * (so this project can override a team-level NEXT_PUBLIC value).
 *
 * If neither is set, the production Comment Protocol / TopNews app ID is used
 * so local and preview builds still initialize Privy.
 */

/** Default when `VITE_PRIVY_APP_ID` / `NEXT_PUBLIC_PRIVY_APP_ID` are unset. */
const DEFAULT_PRIVY_APP_ID = "cmmjbvjyb00uw0clg4evbs1h7";

function normalizeCandidate(raw: unknown): string | undefined {
  if (raw == null || raw === "") return undefined;
  const s = String(raw).replace(/["'\r\n]/g, "").trim();
  if (!s || s === "undefined" || s === "false" || s === "null") return undefined;
  const lower = s.toLowerCase();
  if (
    lower.includes("placeholder") ||
    lower.includes("your_app") ||
    lower.includes("changeme") ||
    lower.includes("replace_me")
  ) {
    return undefined;
  }
  return s;
}

function isPlausiblePrivyAppId(value: string): boolean {
  return /^[a-z0-9]{20,}$/i.test(value);
}

export function getResolvedPrivyAppId(): string | undefined {
  if (
    import.meta.env.VITE_DISABLE_PRIVY === "1" ||
    import.meta.env.VITE_DISABLE_PRIVY === "true"
  ) {
    return undefined;
  }

  const rawCandidates = [
    import.meta.env.VITE_PRIVY_APP_ID,
    import.meta.env.NEXT_PUBLIC_PRIVY_APP_ID,
  ];

  for (const raw of rawCandidates) {
    const normalized = normalizeCandidate(raw);
    if (!normalized) continue;
    if (isPlausiblePrivyAppId(normalized)) {
      return normalized;
    }
  }

  return DEFAULT_PRIVY_APP_ID;
}
