/**
 * Zero-dependency helpers for identifying the private NFT-gated board (`a-rich-mans-news`).
 * Kept separate from `commentProtocol/constants.ts` & `adapter.ts` so read-only feed chunks
 * never pull `@commentzrus/protocol-sdk` or `@solana/web3.js` into the initial entry bundle.
 */
export const RICH_MANS_CATEGORY_KEY = "a-rich-mans-news";
export const RICH_MANS_PATH_PREFIX = "/a-rich-mans-news";

function hasRichMansPathPrefix(rawPath: string): boolean {
  const clean = rawPath.trim().toLowerCase().replace(/^\/+/, "");
  return clean === RICH_MANS_CATEGORY_KEY || clean.startsWith(`${RICH_MANS_CATEGORY_KEY}/`);
}

export function isGatedRichMansTargetUrl(targetId?: string | null): boolean {
  if (typeof targetId !== "string") return false;
  const trimmed = targetId.trim();
  if (!trimmed) return false;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      return hasRichMansPathPrefix(new URL(trimmed).pathname);
    }
  } catch {
    /* fall through to path inspection */
  }
  const pathOnly = trimmed.split(/[?#]/, 1)[0] ?? "";
  return hasRichMansPathPrefix(pathOnly);
}

export function isGatedRichMansCategoryOrPath(
  categoryKey?: string | null,
  pathPrefix?: string | null,
): boolean {
  const normCat = (categoryKey ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  if (normCat === RICH_MANS_CATEGORY_KEY) return true;
  if (pathPrefix && hasRichMansPathPrefix(pathPrefix)) return true;
  return false;
}

export function isPrivateHeadlineBoard(
  categoryKey?: string | null,
  pathPrefix?: string | null,
): boolean {
  const normCat = (categoryKey ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  if (normCat === RICH_MANS_CATEGORY_KEY) return true;
  const normPrefix = (pathPrefix ?? "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  return normPrefix === RICH_MANS_CATEGORY_KEY;
}
