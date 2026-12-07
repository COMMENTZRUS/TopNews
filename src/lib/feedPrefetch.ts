import { getApiBase } from "./apiBase";
import { resolveCategoryFeedKey } from "./categoryFeedKey";
import { matchCategoryInstance } from "./categoryInstances";

export type CategoryItemsListMode = "main" | "newest" | "ask" | "show";

export type FeedItem = {
  _id?: string;
  id?: string;
  url?: string;
  title?: string;
  author?: string;
  points?: number;
  createdAt?: string;
  emoji?: string;
  comments?: unknown;
  commentCount?: number;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyAwardedTx?: string | null;
};

export const FEED_PAGE_SIZE = 60;
export const CLIENT_FEED_FRESH_MS = 4_000;
const CLIENT_FEED_STALE_MS = 10 * 60_000;
const SESSION_STORAGE_PREFIX = "tn_feed_v4:";
const FEED_DIRTY_STORAGE_KEY = "tn_feed_dirty_until";
const FEED_DIRTY_WINDOW_MS = 30_000;
const MAX_SESSION_ENTRIES = 8;

const LEGACY_PUT_ENDPOINTS: Record<CategoryItemsListMode, string> = {
  main: "items/main/pages/cat",
  newest: "items/newest/pages/cat",
  ask: "items/ask/pages/cat",
  show: "items/show/pages/cat",
};

type CachedFeedEntry = {
  items: FeedItem[];
  at: number;
};

type EarlyPrefetchHandle = {
  key: string;
  fresh?: boolean;
  promise: Promise<FeedItem[] | null>;
};

let memoryFeedDirtyUntil = 0;

export function markFeedMutated(windowMs = FEED_DIRTY_WINDOW_MS): void {
  const until = Date.now() + windowMs;
  if (until > memoryFeedDirtyUntil) memoryFeedDirtyUntil = until;
  if (typeof window !== "undefined") {
    window.__tnPrefetchFeed = undefined;
    try {
      window.sessionStorage.setItem(FEED_DIRTY_STORAGE_KEY, String(until));
    } catch {
      /* ignore */
    }
  }
}

export function isFeedDirty(): boolean {
  const now = Date.now();
  if (memoryFeedDirtyUntil > now) return true;
  if (typeof window !== "undefined") {
    try {
      const raw = Number(window.sessionStorage.getItem(FEED_DIRTY_STORAGE_KEY) || 0);
      if (raw > now) {
        memoryFeedDirtyUntil = raw;
        return true;
      }
      if (raw > 0) {
        window.sessionStorage.removeItem(FEED_DIRTY_STORAGE_KEY);
      }
    } catch {
      /* ignore */
    }
  }
  return false;
}

declare global {
  interface Window {
    __tnPrefetchFeed?: EarlyPrefetchHandle;
  }
}

const memoryFeedCache = new Map<string, CachedFeedEntry>();
const inFlightFeedRequests = new Map<string, Promise<FeedItem[]>>();

export function feedCacheKey(
  mode: CategoryItemsListMode,
  categoryKey: string,
  pageNum: number,
): string {
  return `${mode}:${resolveCategoryFeedKey(categoryKey)}:${Math.max(0, pageNum || 0)}`;
}

function isGatedCategoryKey(categoryKey: string): boolean {
  return resolveCategoryFeedKey(categoryKey) === "a-rich-mans-news";
}

function readSessionFeed(key: string): CachedFeedEntry | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_STORAGE_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedFeedEntry;
    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.at !== "number") {
      return undefined;
    }
    if (Date.now() - parsed.at > CLIENT_FEED_STALE_MS) {
      window.sessionStorage.removeItem(`${SESSION_STORAGE_PREFIX}${key}`);
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function writeSessionFeed(key: string, entry: CachedFeedEntry): void {
  if (typeof window === "undefined") return;
  try {
    const storage = window.sessionStorage;
    const fullKey = `${SESSION_STORAGE_PREFIX}${key}`;
    // Keep sessionStorage footprint bounded to the most recent public feeds.
    const feedKeys: Array<{ k: string; at: number }> = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(SESSION_STORAGE_PREFIX) && k !== fullKey) {
        try {
          const parsed = JSON.parse(storage.getItem(k) || "{}") as { at?: number };
          feedKeys.push({ k, at: Number(parsed.at || 0) });
        } catch {
          feedKeys.push({ k, at: 0 });
        }
      }
    }
    if (feedKeys.length >= MAX_SESSION_ENTRIES) {
      feedKeys.sort((a, b) => a.at - b.at);
      for (let i = 0; i <= feedKeys.length - MAX_SESSION_ENTRIES; i++) {
        storage.removeItem(feedKeys[i].k);
      }
    }
    storage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    /* quota or private mode */
  }
}

export function readCachedFeed(
  mode: CategoryItemsListMode,
  categoryKey: string,
  pageNum: number,
): CachedFeedEntry | undefined {
  if (isGatedCategoryKey(categoryKey)) return undefined;
  const key = feedCacheKey(mode, categoryKey, pageNum);
  const mem = memoryFeedCache.get(key);
  if (mem && Date.now() - mem.at <= CLIENT_FEED_STALE_MS) {
    return mem;
  }
  const persisted = readSessionFeed(key);
  if (persisted) {
    memoryFeedCache.set(key, persisted);
    return persisted;
  }
  return undefined;
}

export function writeCachedFeed(
  mode: CategoryItemsListMode,
  categoryKey: string,
  pageNum: number,
  items: FeedItem[],
): void {
  if (isGatedCategoryKey(categoryKey)) return;
  const key = feedCacheKey(mode, categoryKey, pageNum);
  const entry: CachedFeedEntry = { items, at: Date.now() };
  memoryFeedCache.set(key, entry);
  writeSessionFeed(key, entry);
}

export function invalidateCachedFeed(
  mode: CategoryItemsListMode,
  categoryKey: string,
  pageNum: number,
): void {
  const key = feedCacheKey(mode, categoryKey, pageNum);
  memoryFeedCache.delete(key);
  markFeedMutated();
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(`${SESSION_STORAGE_PREFIX}${key}`);
    } catch {
      /* ignore */
    }
  }
}

export function invalidateAllCachedFeeds(): void {
  memoryFeedCache.clear();
  markFeedMutated();
  if (typeof window !== "undefined") {
    try {
      const storage = window.sessionStorage;
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(SESSION_STORAGE_PREFIX)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
  }
}

function preserveKnownCommentCounts(
  incoming: FeedItem[],
  previous?: FeedItem[],
): FeedItem[] {
  if (!previous || previous.length === 0) return incoming;
  const prevCounts = new Map<string, number>();
  for (const item of previous) {
    const id = String(item._id ?? item.id ?? "");
    const count =
      typeof item.commentCount === "number"
        ? item.commentCount
        : typeof item.comments === "number"
          ? item.comments
          : Array.isArray(item.comments)
            ? item.comments.length
            : 0;
    if (id && count > 0) prevCounts.set(id, count);
  }
  if (prevCounts.size === 0) return incoming;
  return incoming.map((item) => {
    const id = String(item._id ?? item.id ?? "");
    const cur =
      typeof item.commentCount === "number"
        ? item.commentCount
        : typeof item.comments === "number"
          ? item.comments
          : Array.isArray(item.comments)
            ? item.comments.length
            : 0;
    const prev = id ? prevCounts.get(id) : undefined;
    if (cur === 0 && prev && prev > 0) {
      return { ...item, commentCount: prev, comments: prev };
    }
    return item;
  });
}

export async function fetchFeedPage(
  pageNum: number,
  categoryKey: string,
  mode: CategoryItemsListMode,
  signal?: AbortSignal,
  accessToken?: string | null,
): Promise<FeedItem[]> {
  const resolvedKey = resolveCategoryFeedKey(categoryKey);
  const safePage = Math.max(0, pageNum || 0);
  const cacheKey = `${mode}:${resolvedKey}:${safePage}`;
  const isGated = resolvedKey === "a-rich-mans-news";
  const dirty = isFeedDirty();
  const inFlightKey = dirty ? `${cacheKey}:fresh` : cacheKey;

  // 1. Consume early inline HTML prefetch promise if it matches this exact public feed!
  if (
    !isGated &&
    typeof window !== "undefined" &&
    window.__tnPrefetchFeed?.key === cacheKey &&
    (!dirty || window.__tnPrefetchFeed.fresh)
  ) {
    const early = window.__tnPrefetchFeed;
    window.__tnPrefetchFeed = undefined;
    try {
      const earlyItems = await early.promise;
      if (Array.isArray(earlyItems)) {
        writeCachedFeed(mode, resolvedKey, safePage, earlyItems);
        return earlyItems;
      }
    } catch {
      /* fall through to standard fetch */
    }
  }

  // 2. Deduplicate concurrent in-flight fetches for public feeds (e.g. hover prefetch + mount).
  if (!isGated && !accessToken) {
    const existing = inFlightFeedRequests.get(inFlightKey);
    if (existing) {
      return existing;
    }
  }

  const runFetch = async (): Promise<FeedItem[]> => {
    const base = getApiBase();
    const params = new URLSearchParams({
      mode,
      cat: resolvedKey,
      page: String(safePage),
      limit: String(FEED_PAGE_SIZE),
    });
    const authHeaders: Record<string, string> = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};

    const canUseEdgeFeed =
      !import.meta.env.DEV && !isGated && !accessToken && safePage <= 5 && !dirty;
    if (canUseEdgeFeed) {
      try {
        const edgeRes = await fetch(`/api/edge-feed?${params.toString()}`, {
          method: "GET",
          signal,
        });
        if (edgeRes.ok) {
          const data = (await edgeRes.json()) as FeedItem[];
          const rawItems = Array.isArray(data) ? data : [];
          const countsComplete = edgeRes.headers.get("x-feed-counts-complete") !== "0";
          const existingCached = readCachedFeed(mode, resolvedKey, safePage)?.items;
          const items = countsComplete
            ? rawItems
            : preserveKnownCommentCounts(rawItems, existingCached);
          if (countsComplete) {
            writeCachedFeed(mode, resolvedKey, safePage, items);
          }
          return items;
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
      }
    }

    if (dirty) {
      params.set("fresh", "1");
    }

    try {
      const getRes = await fetch(`${base}/items/feed?${params.toString()}`, {
        method: "GET",
        headers: authHeaders,
        cache: dirty ? "no-store" : "default",
        signal,
      });
      if (getRes.ok) {
        const data = (await getRes.json()) as FeedItem[];
        const rawItems = Array.isArray(data) ? data : [];
        const countsComplete = getRes.headers.get("x-feed-counts-complete") !== "0";
        const existingCached = !isGated
          ? readCachedFeed(mode, resolvedKey, safePage)?.items
          : undefined;
        const items = countsComplete
          ? rawItems
          : preserveKnownCommentCounts(rawItems, existingCached);
        if (!isGated && countsComplete) {
          writeCachedFeed(mode, resolvedKey, safePage, items);
        }
        return items;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") throw err;
    }

    // Graceful fallback for older API deployments without GET /items/feed.
    try {
      const useTop100 = mode === "main" && safePage === 0;
      const response = await fetch(
        `${base}/${useTop100 ? "items/main/top/cat" : LEGACY_PUT_ENDPOINTS[mode]}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify(
            useTop100
              ? { cat: resolvedKey, limit: FEED_PAGE_SIZE }
              : { pageNumber: safePage, cat: resolvedKey },
          ),
          signal,
        },
      );
      if (!response.ok) throw new Error(`Error: ${response.status}`);
      const data = (await response.json()) as FeedItem[];
      const items = Array.isArray(data) ? data : [];
      if (!isGated) writeCachedFeed(mode, resolvedKey, safePage, items);
      return items;
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError") throw error;
      console.error("Fetch error:", error);
      return [];
    }
  };

  if (!isGated && !accessToken) {
    const p = runFetch().finally(() => {
      inFlightFeedRequests.delete(inFlightKey);
    });
    inFlightFeedRequests.set(inFlightKey, p);
    return p;
  }

  return runFetch();
}

/**
 * Fire-and-forget hover/focus/touch prefetch for any public hub path or categoryKey.
 * Strictly skips NFT-gated `a-rich-mans-news`.
 */
export function prefetchCategoryRoute(
  pathname: string,
  modeOverride?: CategoryItemsListMode,
): void {
  const matched = matchCategoryInstance(pathname);
  if (!matched) return;
  const { def, view } = matched;
  if (isGatedCategoryKey(def.categoryKey)) return;
  const mode: CategoryItemsListMode =
    modeOverride ??
    (view === "new"
      ? "newest"
      : view === "ask"
        ? "ask"
        : view === "show"
          ? "show"
          : "main");
  const hit = readCachedFeed(mode, def.categoryKey, 0);
  if (hit && Date.now() - hit.at < CLIENT_FEED_FRESH_MS) return;
  void fetchFeedPage(0, def.categoryKey, mode).catch(() => {
    /* ignore prefetch errors */
  });
}
