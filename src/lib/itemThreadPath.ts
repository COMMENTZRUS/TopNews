import { pathPrefixForCategoryKey } from "./categoryInstances";

export { pathPrefixForCategoryKey };

export function itemThreadHref(pathPrefix: string, itemId: string): string {
  return `${pathPrefix}/item/${encodeURIComponent(itemId)}`;
}
