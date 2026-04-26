const CATEGORY_ROUTE_OVERRIDES: Array<{ prefix: string; key: string }> = [
  { prefix: "/denizen/good-books", key: "Books" },
  { prefix: "/denizen/open-source-ai", key: "OSS AI" },
  { prefix: "/denizen/cool-hardware", key: "Cool Hardware" },
  { prefix: "/denizen/nature", key: "Nature" },
  { prefix: "/denizen/lo-fi-music", key: "Lo-Fi Music" },
  { prefix: "/denizen/ai-agriculture", key: "AI Agriculture" },
  { prefix: "/denizen/online-courses", key: "Online Courses" },
  { prefix: "/denizen/travel-destinations", key: "Destinations" },
  { prefix: "/degen/dark-ai", key: "Dark AI" },
  { prefix: "/degen/robotics", key: "Robotics" },
  { prefix: "/degen/cyberhacks", key: "CyberHacks" },
  { prefix: "/degen/psychedelics", key: "Psychedelics" },
  { prefix: "/degen/gangsta-rap", key: "Gangsta Rap" },
  { prefix: "/degen/politics", key: "Politics" },
  { prefix: "/degen/sportsbetting", key: "Sportsbetting" },
  { prefix: "/degen/degen", key: "DEGEN" },
];

export function resolveCategoryFeedKey(defaultKey: string): string {
  if (typeof window === "undefined") return defaultKey;
  const path = window.location.pathname;
  const match = CATEGORY_ROUTE_OVERRIDES.find((item) => path.startsWith(item.prefix));
  return match?.key ?? defaultKey;
}
