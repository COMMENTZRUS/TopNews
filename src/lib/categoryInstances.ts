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

export type HubId = "main" | "denizen" | "degen";

export type CategoryInstanceDef = {
  pathPrefix: string;
  /** Value stored on items/comments and sent as `cat` to the API */
  categoryKey: string;
  title: string;
  accent: string;
  hub: HubId;
  /** True for the 3 emoji-linked main-hub boards not shown in the 3x3 text grid */
  emojiOnlyInHub?: boolean;
};

export const CATEGORY_INSTANCES: CategoryInstanceDef[] = [
  { pathPrefix: "/crypto", categoryKey: "Crypto", title: "Crypto", accent: "#053eff", hub: "main" },
  { pathPrefix: "/ai", categoryKey: "AI", title: "AI", accent: "purple", hub: "main" },
  /** Accents align with `TopNewsMenuShell` satellite link colors */
  { pathPrefix: "/memecoins", categoryKey: "Memecoins", title: "Memecoins", accent: "green", hub: "main" },
  { pathPrefix: "/podcasts", categoryKey: "Podcasts", title: "Podcasts", accent: "red", hub: "main" },
  { pathPrefix: "/nft", categoryKey: "NFT", title: "NFT", accent: "#d1d10a", hub: "main" },
  { pathPrefix: "/desci", categoryKey: "DeSci", title: "DeSci", accent: "orange", hub: "main" },
  /** True black bar (named `black` has been misread / overridden in some builds). */
  { pathPrefix: "/film", categoryKey: "Film", title: "Film", accent: "#000000", hub: "main" },
  { pathPrefix: "/gaming", categoryKey: "Gaming", title: "Gaming", accent: "green", hub: "main" },
  {
    pathPrefix: "/awesome-news",
    categoryKey: "awesome-news",
    title: "Awesome News",
    accent: "#0d9488",
    hub: "main",
    emojiOnlyInHub: true,
  },
  {
    pathPrefix: "/a-rich-mans-news",
    categoryKey: "a-rich-mans-news",
    title: "A Rich Man's News",
    accent: "#ff6600",
    hub: "main",
    emojiOnlyInHub: true,
  },
  {
    pathPrefix: "/brutal-news",
    categoryKey: "brutal-news",
    title: "Brutal News",
    accent: "#8b0000",
    hub: "main",
    emojiOnlyInHub: true,
  },
  { pathPrefix: "/denizen/good-books", categoryKey: "good-books", title: "Books", accent: "#053eff", hub: "denizen" },
  {
    pathPrefix: "/denizen/open-source-ai",
    categoryKey: "open-source-ai",
    title: "Open Source AI",
    accent: "purple",
    hub: "denizen",
  },
  {
    pathPrefix: "/denizen/cool-hardware",
    categoryKey: "cool-hardware",
    title: "Cool Hardware",
    accent: "green",
    hub: "denizen",
  },
  { pathPrefix: "/denizen/nature", categoryKey: "nature", title: "Nature", accent: "#5d6d2a", hub: "denizen" },
  {
    pathPrefix: "/denizen/health-and-fitness",
    categoryKey: "health-and-fitness",
    title: "Longevity",
    accent: "red",
    hub: "denizen",
  },
  {
    pathPrefix: "/denizen/ai-agriculture",
    categoryKey: "ai-agriculture",
    title: "AI Agriculture",
    accent: "orange",
    hub: "denizen",
  },
  {
    pathPrefix: "/denizen/online-courses",
    categoryKey: "online-courses",
    title: "Learning Tools",
    accent: "brown",
    hub: "denizen",
  },
  {
    pathPrefix: "/denizen/travel-destinations",
    categoryKey: "travel-destinations",
    title: "AI Hollywood",
    accent: "#122ea8",
    hub: "denizen",
  },
  { pathPrefix: "/degen/dark-ai", categoryKey: "dark-ai", title: "Dark AI", accent: "#053eff", hub: "degen" },
  { pathPrefix: "/degen/robotics", categoryKey: "robotics", title: "Robotics", accent: "orange", hub: "degen" },
  { pathPrefix: "/degen/cyberhacks", categoryKey: "cyberhacks", title: "CyberHacks", accent: "green", hub: "degen" },
  { pathPrefix: "/degen/psychedelia", categoryKey: "psychedelia", title: "Psychedelia", accent: "#5d6d2a", hub: "degen" },
  { pathPrefix: "/degen/gangsta-rap", categoryKey: "gangsta-rap", title: "Gangsta Rap", accent: "black", hub: "degen" },
  { pathPrefix: "/degen/politics", categoryKey: "politics", title: "Politics", accent: "purple", hub: "degen" },
  { pathPrefix: "/degen/sportsbetting", categoryKey: "sportsbetting", title: "Sportsbetting", accent: "red", hub: "degen" },
  { pathPrefix: "/degen/degen", categoryKey: "degen", title: "DEGEN", accent: "#122ea8", hub: "degen" },
];

const SORTED_INSTANCES = [...CATEGORY_INSTANCES].sort(
  (a, b) => b.pathPrefix.length - a.pathPrefix.length,
);

const LEGACY_CATEGORY_KEY_ALIASES: Record<string, string> = {
  depin: "podcasts",
  longevity: "health-and-fitness",
  "lo-fi-music": "health-and-fitness",
  "ai-hollywood": "travel-destinations",
  psychedelics: "psychedelia",
};

const LEGACY_PATH_PREFIX_ALIASES: Array<[string, string]> = [
  ["/denizen/ai-hollywood", "/denizen/travel-destinations"],
  ["/denizen/lo-fi-music", "/denizen/health-and-fitness"],
  ["/denizen/longevity", "/denizen/health-and-fitness"],
  ["/degen/psychedelics", "/degen/psychedelia"],
  ["/depin", "/podcasts"],
];

function findCategoryInstanceByKey(rawKey?: string): CategoryInstanceDef | undefined {
  const trimmed = (rawKey ?? "").trim();
  if (!trimmed) return undefined;
  const exact = CATEGORY_INSTANCES.find((i) => i.categoryKey === trimmed);
  if (exact) return exact;
  const lower = trimmed.toLowerCase();
  const canonicalKeyLower = LEGACY_CATEGORY_KEY_ALIASES[lower] ?? lower;
  return CATEGORY_INSTANCES.find((i) => i.categoryKey.toLowerCase() === canonicalKeyLower);
}

function normalizePathnameForCategory(pathname: string): string {
  const lower = (pathname || "/").toLowerCase();
  for (const [alias, canonical] of LEGACY_PATH_PREFIX_ALIASES) {
    if (!lower.startsWith(alias)) continue;
    const rest = lower.slice(alias.length);
    if (rest === "" || rest.startsWith("/")) {
      return `${canonical}${rest}`;
    }
  }
  return lower;
}

export function pathPrefixForCategoryKey(categoryKey: string): string {
  return findCategoryInstanceByKey(categoryKey)?.pathPrefix ?? "/crypto";
}

export function categoryInstanceForKey(categoryKey: string): CategoryInstanceDef {
  return findCategoryInstanceByKey(categoryKey) ?? CATEGORY_INSTANCES[0];
}

export function categoryInstanceForPathPrefix(pathPrefix: string): CategoryInstanceDef | null {
  const clean = normalizePathnameForCategory(pathPrefix.trim().replace(/\/+$/, ""));
  return CATEGORY_INSTANCES.find((i) => i.pathPrefix === clean) ?? null;
}

export function categoryKeyForPathPrefix(pathPrefix: string): string {
  return categoryInstanceForPathPrefix(pathPrefix)?.categoryKey ?? "Crypto";
}

export function titleForCategory(cat?: string): string {
  if (!cat) return "Crypto";
  return findCategoryInstanceByKey(cat)?.title ?? cat;
}

/** Match any pathname belonging to a category instance (with segment boundary check). */
export function matchCategoryByPathname(pathname: string): CategoryInstanceDef | null {
  const normalized = normalizePathnameForCategory(pathname);
  for (const def of SORTED_INSTANCES) {
    if (!normalized.startsWith(def.pathPrefix)) continue;
    const rest = normalized.slice(def.pathPrefix.length);
    if (rest === "" || rest.startsWith("/")) {
      return def;
    }
  }
  return null;
}

/** Hub menu rows (3, 3, 2 layout) derived directly from `CATEGORY_INSTANCES`. */
export function getHubMenuRows(hub: HubId): CategoryInstanceDef[][] {
  const list = CATEGORY_INSTANCES.filter((c) => c.hub === hub && !c.emojiOnlyInHub);
  const rows: CategoryInstanceDef[][] = [];
  for (let i = 0; i < list.length; i += 3) {
    rows.push(list.slice(i, i + 3));
  }
  return rows;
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
  const normalized = normalizePathnameForCategory(pathname);
  for (const def of SORTED_INSTANCES) {
    if (!normalized.startsWith(def.pathPrefix)) continue;
    const rest = normalized.slice(def.pathPrefix.length);
    if (rest === "" || rest === "/") {
      return { def, view: "main" };
    }
    if (!rest.startsWith("/")) {
      continue;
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
  const normalized = normalizePathnameForCategory(pathname).replace(/\/+$/, "");
  for (const def of SORTED_INSTANCES) {
    if (normalized === `${def.pathPrefix}/jobs-selected`) {
      return def;
    }
  }
  return null;
}
