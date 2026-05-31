import { HUB_INSTANCE_FEED_KEYS, hubPrefixForFeedKey } from "./hubCategoryKeys";

const CATEGORY_ROUTE_OVERRIDES: Array<{ prefix: string; key: string }> = HUB_INSTANCE_FEED_KEYS.map(
  (key) => ({
    prefix: hubPrefixForFeedKey(key),
    key,
  }),
).sort((a, b) => b.prefix.length - a.prefix.length);

export function resolveCategoryFeedKey(defaultKey: string): string {
  if (typeof window === "undefined") return defaultKey;
  const path = window.location.pathname;
  const match = CATEGORY_ROUTE_OVERRIDES.find((item) => path.startsWith(item.prefix));
  return match?.key ?? defaultKey;
}
