import {
  categoryInstanceForKey,
  categoryInstanceForPathPrefix,
  type CategoryInstanceDef,
  type HubId,
} from "./categoryInstances";

export type CategoryLinkSource =
  | "hub_menu"
  | "hub_emoji"
  | "top_nav"
  | "category_header"
  | "item_tag"
  | "prize_pools"
  | "leaderboard"
  | "og69_badge";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Converts a visible category title (e.g. "AI Hollywood", "A Rich Man's News")
 * into a GA4-safe snake_case slug (e.g. "ai_hollywood", "a_rich_mans_news").
 */
export function categoryEventSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * GA4 event name for a specific category link click (always <= 40 chars).
 * Example: "Crypto" -> "category_click_crypto", "AI Hollywood" -> "category_click_ai_hollywood".
 */
export function categoryClickEventName(def: Pick<CategoryInstanceDef, "title">): string {
  return `category_click_${categoryEventSlug(def.title)}`.slice(0, 40);
}

function sendGtagEvent(eventName: string, params: Record<string, string>) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  try {
    window.gtag("event", eventName, params);
  } catch {
    /* never block navigation if analytics fails */
  }
}

/**
 * Fires both:
 *  1) A dedicated per-category GA4 event (`category_click_<slug>`) so every category
 *     appears as its own row immediately in Reports -> Engagement -> Events.
 *  2) A unified rollup event (`category_link_click`) with category/hub/source params
 *     for cross-category Explorations and custom dimension breakdowns.
 */
export function trackCategoryLinkClick(
  target: CategoryInstanceDef | string,
  source: CategoryLinkSource,
): void {
  const def: CategoryInstanceDef | null =
    typeof target === "string"
      ? target.startsWith("/")
        ? categoryInstanceForPathPrefix(target)
        : categoryInstanceForKey(target)
      : target;

  if (!def) return;

  const slug = categoryEventSlug(def.title);
  const params: Record<string, string> = {
    category_key: def.categoryKey,
    category_title: def.title,
    category_slug: slug,
    category_path: def.pathPrefix,
    category_hub: def.hub,
    link_source: source,
  };

  sendGtagEvent(categoryClickEventName(def), params);
  sendGtagEvent("category_link_click", params);
}

export function trackHubLinkClick(targetHub: HubId, fromHub: HubId): void {
  sendGtagEvent("hub_link_click", {
    target_hub: targetHub,
    from_hub: fromHub,
  });
}
