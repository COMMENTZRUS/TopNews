import CommentsPage from "../crypto/cryptoCommentItems2";

type Props = { feedKey: string; pathPrefix: string };

/** Hub instance comments — uses the same list UI as legacy verticals but with the hub `category` key. */
export default function HubCategoryCommentItems({ feedKey, pathPrefix }: Props) {
  return <CommentsPage key={`${feedKey}-${pathPrefix}`} categoryKey={feedKey} pathPrefix={pathPrefix} />;
}
