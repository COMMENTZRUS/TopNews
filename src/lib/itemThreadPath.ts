/**
 * Path prefix for the story thread route. Legacy verticals use `/crypto/item/:id`
 * with `localStorage.tnCommentCategory` for API scoping; AI keeps a dedicated shell at `/ai/item/:id`.
 */
export function itemThreadPathPrefix(categoryKey: string): string {
  return categoryKey === "AI" ? "/ai/item" : "/crypto/item";
}
