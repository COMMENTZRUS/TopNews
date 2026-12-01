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
  /** Accents align with `TopNewsMenuShell` satellite link colors */
  { pathPrefix: "/memecoins", categoryKey: "Memecoins", title: "Memecoins", accent: "green" },
  { pathPrefix: "/podcasts", categoryKey: "Podcasts", title: "Podcasts", accent: "red" },
  { pathPrefix: "/nft", categoryKey: "NFT", title: "NFT", accent: "#d1d10a" },
  { pathPrefix: "/desci", categoryKey: "DeSci", title: "DeSci", accent: "orange" },
  /** True black bar (named `black` has been misread / overridden in some builds). */
  { pathPrefix: "/film", categoryKey: "Film", title: "Film", accent: "#000000" },
  { pathPrefix: "/gaming", categoryKey: "Gaming", title: "Gaming", accent: "green" },
  { pathPrefix: "/awesome-news", categoryKey: "awesome-news", title: "Awesome News", accent: "#0d9488" },
  { pathPrefix: "/a-rich-mans-news", categoryKey: "a-rich-mans-news", title: "A Rich Man's News", accent: "#ff6600" },
  { pathPrefix: "/brutal-news", categoryKey: "brutal-news", title: "Brutal News", accent: "#8b0000" },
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
    title: "Longevity",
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
  { pathPrefix: "/degen/psychedelia", categoryKey: "psychedelia", title: "Psychedelia", accent: "#5d6d2a" },
  { pathPrefix: "/degen/gangsta-rap", categoryKey: "gangsta-rap", title: "Gangsta Rap", accent: "black" },
  { pathPrefix: "/degen/politics", categoryKey: "politics", title: "Politics", accent: "purple" },
  { pathPrefix: "/degen/sportsbetting", categoryKey: "sportsbetting", title: "Sportsbetting", accent: "red" },
  { pathPrefix: "/degen/degen", categoryKey: "degen", title: "DEGEN", accent: "#122ea8" },
];

export function pathPrefixForCategoryKey(categoryKey: string): string {
  return CATEGORY_INSTANCES.find((i) => i.categoryKey === categoryKey)?.pathPrefix ?? "/crypto";
}

/** Solid `<td style={{ backgroundColor }}>` for hub header/footer bars. */
export function hubBarBackground(accent: string): string {
  const a = accent.trim().toLowerCase();
  if (a === "black") return "#000000";
  return accent;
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
  "podcasts",
  "nft",
  "desci",
  "film",
  "gaming",
] as const;

/** Legacy flat URLs (`/crypto-new`, `/ai-comments`, …) → nested instance URLs */
export const LEGACY_CATEGORY_REDIRECTS: Array<{ from: string; to: string }> = [
  ...LEGACY_SLUGS.flatMap(
    (slug) =>
      [
        { from: `/${slug}-new`, to: `/${slug}/new` },
        { from: `/${slug}-comments`, to: `/${slug}/comments` },
        { from: `/${slug}-ask`, to: `/${slug}/ask` },
        { from: `/${slug}-show`, to: `/${slug}/show` },
        { from: `/${slug}-submit`, to: `/${slug}/submit` },
      ] as const,
  ),
  { from: "/depin-new", to: "/podcasts/new" },
  { from: "/depin-comments", to: "/podcasts/comments" },
  { from: "/depin-ask", to: "/podcasts/ask" },
  { from: "/depin-show", to: "/podcasts/show" },
  { from: "/depin-submit", to: "/podcasts/submit" },
];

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
