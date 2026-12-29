const SESSION_GRANT_TTL_MS = 10 * 60 * 1000;
const sessionGrantCache = new Map<string, number>();

export function makeRichMansGrantCacheKey(userId: string, walletKey: string): string {
  return `${userId}::${walletKey}`;
}

export function hasFreshRichMansSessionGrant(
  userId: string | undefined | null,
  walletKey: string,
): boolean {
  if (!userId) return false;
  const key = makeRichMansGrantCacheKey(userId, walletKey);
  const ts = sessionGrantCache.get(key);
  if (!ts) return false;
  if (Date.now() - ts >= SESSION_GRANT_TTL_MS) {
    sessionGrantCache.delete(key);
    return false;
  }
  return true;
}

export function setRichMansSessionGrant(userId: string, walletKey: string): void {
  sessionGrantCache.set(makeRichMansGrantCacheKey(userId, walletKey), Date.now());
}

export function deleteRichMansSessionGrant(userId: string, walletKey: string): void {
  sessionGrantCache.delete(makeRichMansGrantCacheKey(userId, walletKey));
}

export function clearRichMansGrantCache(): void {
  sessionGrantCache.clear();
}
