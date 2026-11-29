import { pathPrefixForCategoryKey } from "./categoryInstances";

export { pathPrefixForCategoryKey };

export function itemThreadHref(pathPrefix: string, itemId: string): string {
  return `${pathPrefix}/item/${encodeURIComponent(itemId)}`;
}

/** API may send `commentCount`, or `comments` as an array or a numeric count — normalize for list rows. */
export function threadCommentCount(item: { comments?: unknown; commentCount?: unknown }): number {
  const explicit = item.commentCount;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 0) {
    return Math.floor(explicit);
  }
  const c = item.comments;
  if (Array.isArray(c)) return c.length;
  if (typeof c === "number" && Number.isFinite(c) && c >= 0) return Math.floor(c);
  return 0;
}

/** Keys item/comment shells read when opening a thread from a list row. */
export function primeItemThreadNavigation(pathPrefix: string, categoryKey: string, itemId: string): void {
  localStorage.setItem("selectedItem", itemId);
  localStorage.setItem("tnCommentCategory", categoryKey);
  localStorage.setItem("tnItemPathPrefix", pathPrefix);
}
