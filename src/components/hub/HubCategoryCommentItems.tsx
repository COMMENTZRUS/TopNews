import CommentsPage from "../crypto/cryptoCommentItems2";

type Props = { feedKey: string };

/** Hub instance comments — uses the same list UI as legacy verticals but with the hub `category` key. */
export default function HubCategoryCommentItems({ feedKey }: Props) {
  return <CommentsPage key={feedKey} categoryKey={feedKey} />;
}
