/**
 * All TopNews “HN instances”: same nav + features, unique `categoryKey` for the API.
 * `pathPrefix` is the React Router base (no trailing slash).
 */
export type CategoryView =
  | "main"
  | "new"
  | "comments"
  | "ask"
  | "show"
  | "jobs"
  | "submit"
  | "job-submit";

export type CategoryInstanceDef = {
  pathPrefix: string;
  /** Value stored on items/comments and sent as `cat` to the API */
  categoryKey: string;
  title: string;
  accent: string;
};

export const CATEGORY_INSTANCES: CategoryInstanceDef[] = [
  { pathPrefix: "/crypto", categoryKey: "Crypto", title: "Crypto", accent: "#053eff" },
  { pathPrefix: "/ai", categoryKey: "AI", title: "AI", accent: "purple" },
  { pathPrefix: "/memecoins", categoryKey: "Memecoins", title: "Memecoins", accent: "#c47a00" },
  { pathPrefix: "/depin", categoryKey: "DePIN", title: "DePIN", accent: "#2d6a4f" },
  { pathPrefix: "/nft", categoryKey: "NFT", title: "NFT", accent: "#6a4c93" },
  { pathPrefix: "/desci", categoryKey: "DeSci", title: "DeSci", accent: "#bc6c25" },
  { pathPrefix: "/film", categoryKey: "Film", title: "Film", accent: "#9d0208" },
  { pathPrefix: "/gaming", categoryKey: "Gaming", title: "Gaming", accent: "#0077b6" },
  { pathPrefix: "/denizen/good-books", categoryKey: "good-books", title: "Books", accent: "#053eff" },
  {
    pathPrefix: "/denizen/open-source-ai",
    categoryKey: "open-source-ai",
    title: "Open Source AI",
    accent: "purple",
  },
  { pathPrefix: "/denizen/cool-hardware", categoryKey: "cool-hardware", title: "Cool Hardware", accent: "green" },
  { pathPrefix: "/denizen/nature", categoryKey: "nature", title: "Nature", accent: "#5d6d2a" },
  {
    pathPrefix: "/denizen/health-and-fitness",
    categoryKey: "health-and-fitness",
    title: "Health and Fitness",
    accent: "red",
  },
  { pathPrefix: "/denizen/ai-agriculture", categoryKey: "ai-agriculture", title: "AI Agriculture", accent: "orange" },
  { pathPrefix: "/denizen/online-courses", categoryKey: "online-courses", title: "Learning Tools", accent: "brown" },
  {
    pathPrefix: "/denizen/travel-destinations",
    categoryKey: "travel-destinations",
    title: "Destinations",
    accent: "#122ea8",
  },
  { pathPrefix: "/degen/dark-ai", categoryKey: "dark-ai", title: "Dark AI", accent: "#053eff" },
  { pathPrefix: "/degen/robotics", categoryKey: "robotics", title: "Robotics", accent: "orange" },
  { pathPrefix: "/degen/cyberhacks", categoryKey: "cyberhacks", title: "CyberHacks", accent: "green" },
  { pathPrefix: "/degen/psychedelics", categoryKey: "psychedelics", title: "Psychedelics", accent: "#5d6d2a" },
  { pathPrefix: "/degen/gangsta-rap", categoryKey: "gangsta-rap", title: "Gangsta Rap", accent: "black" },
  { pathPrefix: "/degen/politics", categoryKey: "politics", title: "Politics", accent: "purple" },
  { pathPrefix: "/degen/sportsbetting", categoryKey: "sportsbetting", title: "Sportsbetting", accent: "red" },
  { pathPrefix: "/degen/degen", categoryKey: "degen", title: "DEGEN", accent: "#122ea8" },
];

export function pathPrefixForCategoryKey(categoryKey: string): string {
  return CATEGORY_INSTANCES.find((i) => i.categoryKey === categoryKey)?.pathPrefix ?? "/crypto";
}

const VIEW_SEGMENTS = new Set<string>([
  "new",
  "comments",
  "ask",
  "show",
  "jobs",
  "submit",
  "job-submit",
]);

export function matchCategoryInstance(pathname: string): {
  def: CategoryInstanceDef;
  view: CategoryView;
} | null {
  const sorted = [...CATEGORY_INSTANCES].sort((a, b) => b.pathPrefix.length - a.pathPrefix.length);
  for (const def of sorted) {
    if (!pathname.startsWith(def.pathPrefix)) continue;
    const rest = pathname.slice(def.pathPrefix.length);
    if (rest === "" || rest === "/") {
      return { def, view: "main" };
    }
    if (!rest.startsWith("/")) {
      return null;
    }
    const tail = rest.slice(1);
    const firstSeg = tail.split("/")[0] ?? "";
    if (VIEW_SEGMENTS.has(firstSeg)) {
      return { def, view: firstSeg as CategoryView };
    }
    return null;
  }
  return null;
}

const LEGACY_SLUGS = [
  "crypto",
  "ai",
  "memecoins",
  "depin",
  "nft",
  "desci",
  "film",
  "gaming",
] as const;

/** Legacy flat URLs (`/crypto-new`, `/ai-comments`, …) → nested instance URLs */
export const LEGACY_CATEGORY_REDIRECTS: Array<{ from: string; to: string }> = LEGACY_SLUGS.flatMap(
  (slug) =>
    [
      { from: `/${slug}-new`, to: `/${slug}/new` },
      { from: `/${slug}-comments`, to: `/${slug}/comments` },
      { from: `/${slug}-ask`, to: `/${slug}/ask` },
      { from: `/${slug}-show`, to: `/${slug}/show` },
      { from: `/${slug}-submit`, to: `/${slug}/submit` },
    ] as const,
);

/** `/crypto/jobs-selected` and `/degen/dark-ai/jobs-selected` → instance def (no id in path). */
export function matchCategoryJobsSelectedPath(pathname: string): CategoryInstanceDef | null {
  const sorted = [...CATEGORY_INSTANCES].sort((a, b) => b.pathPrefix.length - a.pathPrefix.length);
  for (const def of sorted) {
    if (pathname === `${def.pathPrefix}/jobs-selected`) {
      return def;
    }
  }
  return null;
}
