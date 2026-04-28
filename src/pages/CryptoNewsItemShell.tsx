import { useEffect } from "react";
import CryptoNewsItem from "./cryptoNewsItem";
import { pathPrefixForCategoryKey } from "../lib/categoryInstances";

/** Sets thread + API category context for any non-AI instance item route. */
export default function CryptoNewsItemShell({ categoryKey }: { categoryKey: string }) {
  useEffect(() => {
    const pp = pathPrefixForCategoryKey(categoryKey);
    localStorage.setItem("tnCommentCategory", categoryKey);
    localStorage.setItem("tnItemPathPrefix", pp);
  }, [categoryKey]);
  return <CryptoNewsItem />;
}
