import { CATEGORY_INSTANCES, categoryInstanceForKey } from "./categoryInstances";

export type SubmitPostType = "story" | "ask" | "show";

const COMMON_ASK_PREFIXES = [
  "ask:",
  "asktt:",
  "asktn:",
  "askhn:",
  "askcn:",
  "askain:",
  "ask tt:",
  "ask tn:",
  "ask hn:",
  "ask cn:",
  "ask ain:",
  "ask topnews:",
  "ask toptop:",
] as const;

const COMMON_SHOW_PREFIXES = [
  "show:",
  "showtt:",
  "showtn:",
  "showhn:",
  "showcn:",
  "showain:",
  "show tt:",
  "show tn:",
  "show hn:",
  "show cn:",
  "show ain:",
  "show topnews:",
  "show toptop:",
] as const;

function collectPrefixes(kind: "ask" | "show", categoryKey?: string): string[] {
  const base = kind === "ask" ? COMMON_ASK_PREFIXES : COMMON_SHOW_PREFIXES;
  const set = new Set<string>(base);
  const boards = categoryKey
    ? [categoryInstanceForKey(categoryKey)]
    : CATEGORY_INSTANCES;

  for (const b of boards) {
    const title = b.title.trim().toLowerCase();
    const key = b.categoryKey.trim().toLowerCase();
    if (title) {
      set.add(`${kind} ${title}:`);
      if (!title.includes(" ")) {
        set.add(`${kind}${title}:`);
      }
    }
    if (key) {
      set.add(`${kind} ${key}:`);
      if (!key.includes(" ") && !key.includes("-")) {
        set.add(`${kind}${key}:`);
      }
    }
  }
  return Array.from(set);
}

export function hasShowPrefix(title?: string | null, categoryKey?: string): boolean {
  const clean = (title || "").trim().toLowerCase();
  if (!clean) return false;
  return collectPrefixes("show", categoryKey).some((p) => clean.startsWith(p));
}

export function hasAskPrefix(title?: string | null, categoryKey?: string): boolean {
  const clean = (title || "").trim().toLowerCase();
  if (!clean) return false;
  return collectPrefixes("ask", categoryKey).some((p) => clean.startsWith(p));
}

export function isShowItem(
  item: { title?: string | null },
  categoryKey?: string,
): boolean {
  return hasShowPrefix(item.title, categoryKey);
}

export function isAskItem(
  item: { title?: string | null; url?: string | null; text?: string | null },
  categoryKey?: string,
): boolean {
  if (hasAskPrefix(item.title, categoryKey)) return true;
  const hasUrl = Boolean((item.url || "").trim());
  const hasText = Boolean((item.text || "").trim());
  return !hasUrl && hasText && !hasShowPrefix(item.title, categoryKey);
}

export function formatSubmitTitleForType(
  rawTitle: string,
  postType: SubmitPostType,
  boardTitle: string,
  categoryKey?: string,
): string {
  const trimmed = (rawTitle || "").trim();
  if (!trimmed || postType === "story") return trimmed;
  if (postType === "ask") {
    return hasAskPrefix(trimmed, categoryKey) ? trimmed : `Ask ${boardTitle}: ${trimmed}`;
  }
  return hasShowPrefix(trimmed, categoryKey) ? trimmed : `Show ${boardTitle}: ${trimmed}`;
}
