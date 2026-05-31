import { useMemo } from "react";
import CryptoNewsItem from "./cryptoNewsItem";
import { CATEGORY_INSTANCES, pathPrefixForCategoryKey } from "../lib/categoryInstances";

/** Sets thread + API category context for any non-AI instance item route. */
export default function CryptoNewsItemShell({ categoryKey }: { categoryKey: string }) {
  const instance = useMemo(
    () => CATEGORY_INSTANCES.find((i) => i.categoryKey === categoryKey) ?? CATEGORY_INSTANCES[0],
    [categoryKey],
  );

  /** Sync before child effects run — `useEffect` here ran too late for `CryptoSelectedItem`’s first fetch. */
  if (typeof localStorage !== "undefined") {
    localStorage.setItem("tnCommentCategory", categoryKey);
    localStorage.setItem("tnItemPathPrefix", pathPrefixForCategoryKey(categoryKey));
  }

  return <CryptoNewsItem categoryInstance={instance} />;
}
