import React from "react";
import CategoryItemsFeed from "../category/CategoryItemsFeed";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";

type Props = { feedKey: string };

/** @deprecated Prefer `CategoryItemsFeed` with `categoryKey` — wrapper for older hub imports. */
const HubCategoryFeedItems: React.FC<Props> = ({ feedKey }) => (
  <CategoryItemsFeed
    categoryKey={feedKey}
    mode="main"
    pathPrefix={pathPrefixForCategoryKey(feedKey)}
  />
);

export default HubCategoryFeedItems;
