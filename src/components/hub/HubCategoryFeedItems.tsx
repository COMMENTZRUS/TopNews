import React from "react";
import CategoryItemsFeed from "../category/CategoryItemsFeed";

type Props = { feedKey: string };

/** @deprecated Prefer `CategoryItemsFeed` with `categoryKey` — wrapper for older hub imports. */
const HubCategoryFeedItems: React.FC<Props> = ({ feedKey }) => (
  <CategoryItemsFeed categoryKey={feedKey} mode="main" />
);

export default HubCategoryFeedItems;
