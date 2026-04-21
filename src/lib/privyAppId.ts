/**
 * Privy app ID from Vite build env. Supports both Vite (`VITE_*`) and common
 * deployment naming (`NEXT_PUBLIC_*`) so Vercel can reuse the same variable
 * as Next.js apps (e.g. comment-protocol).
 */
export function getResolvedPrivyAppId(): string | undefined {
  const rawCandidates = [
    import.meta.env.VITE_PRIVY_APP_ID,
    import.meta.env.NEXT_PUBLIC_PRIVY_APP_ID,
  ];

  for (const raw of rawCandidates) {
    if (raw == null || raw === "") continue;
    const normalized = String(raw).replace(/["'\r\n]/g, "").trim();
    if (/^[a-z0-9]{20,}$/i.test(normalized)) {
      return normalized;
    }
  }

  return undefined;
}
