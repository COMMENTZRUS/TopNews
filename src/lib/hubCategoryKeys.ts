/**
 * Canonical API `category` values for the 16 hub instances.
 * These intentionally match the URL slug segment after `/denizen/` or `/degen/`.
 */
export const HUB_INSTANCE_FEED_KEYS = [
  "good-books",
  "open-source-ai",
  "cool-hardware",
  "nature",
  "health-and-fitness",
  "ai-agriculture",
  "online-courses",
  "travel-destinations",
  "dark-ai",
  "robotics",
  "cyberhacks",
  "psychedelics",
  "gangsta-rap",
  "politics",
  "sportsbetting",
  "degen",
] as const;

export type HubInstanceFeedKey = (typeof HUB_INSTANCE_FEED_KEYS)[number];

export const hubPrefixForFeedKey = (key: HubInstanceFeedKey) =>
  [
    "good-books",
    "open-source-ai",
    "cool-hardware",
    "nature",
    "health-and-fitness",
    "ai-agriculture",
    "online-courses",
    "travel-destinations",
  ].includes(key)
    ? `/denizen/${key}`
    : `/degen/${key}`;
