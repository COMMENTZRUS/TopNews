/**
 * Moderation affordance for item/comment rows: authors may delete their own content.
 * Flag / report UI is removed until a dedicated moderation API exists.
 */
export function itemModerationLabel(
  author: string | undefined | null,
  viewer: string | null | undefined,
): "delete?" | null {
  const me = viewer && viewer !== "null" ? viewer : null;
  if (me != null && author === me) return "delete?";
  return null;
}
