import { Link } from "react-router-dom";
import { trackCategoryLinkClick } from "../../lib/analytics";
import { pathPrefixForCategoryKey, titleForCategory } from "../../lib/categoryInstances";
import {
  itemThreadHref,
  primeItemThreadNavigation,
  threadCommentCount,
} from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { displayItemEmoji } from "../../lib/submitEmojis";
import { ItemBountyPill } from "../commentProtocol/BountyBadge";

export interface CrossHubItem {
  id?: string;
  _id?: string;
  title: string;
  emoji?: string;
  url?: string;
  author?: string;
  points?: number;
  comments?: number | string[];
  commentCount?: number;
  category?: string;
  createdAt?: string;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyAwardedTx?: string | null;
}

export function CrossHubItemRow({
  item,
  index,
  showEmoji = false,
  showBounty = false,
  linkAuthor = false,
  asTableRow = false,
}: {
  item: CrossHubItem;
  index: number;
  showEmoji?: boolean;
  showBounty?: boolean;
  linkAuthor?: boolean;
  asTableRow?: boolean;
}) {
  const id = String(item._id ?? item.id ?? index);
  const cat = item.category || "Crypto";
  const prefix = pathPrefixForCategoryKey(cat);
  const href = safeExternalHref(item.url);
  const host = href ? stripToDomain(href) : "";
  const commentCount = threadCommentCount(item);

  const inner = (
    <>
      <div style={asTableRow ? { fontSize: "10pt" } : undefined}>
        <span style={{ color: "#828282", marginRight: "6px" }}>{index + 1}.</span>
        {showEmoji && item.emoji ? (
          <span style={{ marginRight: "4px" }} aria-hidden>
            {displayItemEmoji(item.emoji)}
          </span>
        ) : null}
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" style={{ color: "#000" }}>
            {item.title}
          </a>
        ) : (
          <Link
            to={itemThreadHref(prefix, id)}
            onClick={() => primeItemThreadNavigation(prefix, cat, id)}
            style={{ color: "#000" }}
          >
            {item.title}
          </Link>
        )}
        {host ? (
          <span
            style={{
              fontSize: asTableRow ? "8pt" : "10px",
              color: "#828282",
              marginLeft: "5px",
            }}
          >
            ({host})
          </span>
        ) : null}
        {showBounty ? (
          <ItemBountyPill
            amount={item.bountyAmount}
            mint={item.bountyMint}
            awardedTx={item.bountyAwardedTx}
          />
        ) : null}
      </div>
      <div
        style={{
          fontSize: asTableRow ? "8pt" : "10px",
          color: "#828282",
          paddingLeft: asTableRow ? "20px" : "18px",
          marginTop: "2px",
        }}
      >
        {item.points ?? 0} {(item.points ?? 0) === 1 ? "point" : "points"} by{" "}
        {linkAuthor && item.author ? (
          <Link to={`/user/${encodeURIComponent(item.author)}`} style={{ color: "#828282" }}>
            {item.author}
          </Link>
        ) : (
          item.author || "anon"
        )}{" "}
        {timeSince(item.createdAt)} |{" "}
        <Link
          to={prefix}
          style={{ color: "#053eff" }}
          onClick={() => trackCategoryLinkClick(cat, "item_tag")}
        >
          [{titleForCategory(cat)}]
        </Link>{" "}
        |{" "}
        <Link
          to={itemThreadHref(prefix, id)}
          onClick={() => primeItemThreadNavigation(prefix, cat, id)}
          style={{ color: "#828282" }}
        >
          {commentCount} {commentCount === 1 ? "comment" : "comments"}
        </Link>
      </div>
    </>
  );

  if (asTableRow) {
    return (
      <tr>
        <td style={{ paddingBottom: "8px" }}>{inner}</td>
      </tr>
    );
  }
  return <div style={{ marginBottom: "10px" }}>{inner}</div>;
}
