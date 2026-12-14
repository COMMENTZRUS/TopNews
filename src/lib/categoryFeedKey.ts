import { matchCategoryByPathname } from "./categoryInstances";

/**
 * Resolves the canonical category feed key.
 * When `defaultKey` is explicitly provided, it is returned directly so cross-category
 * prefetches and invalidations are never poisoned by `window.location.pathname`.
 * Only falls back to matching `window.location.pathname` (with segment boundaries) when omitted.
 */
export function resolveCategoryFeedKey(defaultKey?: string): string {
  const trimmed = defaultKey?.trim();
  if (trimmed) return trimmed;
  if (typeof window === "undefined") return "Crypto";
  return matchCategoryByPathname(window.location.pathname)?.categoryKey ?? "Crypto";
}
