import { CATEGORY_INSTANCES, pathPrefixForCategoryKey } from "./categoryInstances";

/**
 * Canonical API `category` values for the 16 hub instances (`/denizen/*` and `/degen/*`),
 * derived from `CATEGORY_INSTANCES`.
 */
export const HUB_INSTANCE_FEED_KEYS: readonly string[] = CATEGORY_INSTANCES.filter(
  (c) => c.hub === "denizen" || c.hub === "degen",
).map((c) => c.categoryKey);

export const hubPrefixForFeedKey = (key: string): string => pathPrefixForCategoryKey(key);
