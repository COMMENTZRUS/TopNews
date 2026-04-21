/**
 * Privy app ID from Vite build env. Supports both Vite (`VITE_*`) and common
 * deployment naming (`NEXT_PUBLIC_*`) so Vercel can reuse the same variable
 * as Next.js apps (e.g. comment-protocol).
 *
 * VITE_PRIVY_APP_ID wins over NEXT_PUBLIC_PRIVY_APP_ID when both are set
 * (so this project can override a bad team-level NEXT_PUBLIC value).
 */

const BLOCKED_APP_IDS = new Set([
  // Legacy hardcoded fallback that Privy rejects (invalid / revoked).
  "cmmjbvjyb00uw0clg4evbs1h7",
]);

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
    if (BLOCKED_APP_IDS.has(normalized.toLowerCase())) continue;
    // Privy dashboard IDs are alphanumeric CUID-style strings (typically cm… / cl…).
    if (/^[a-z0-9]{20,}$/i.test(normalized)) {
      return normalized;
    }
  }

  return undefined;
}
