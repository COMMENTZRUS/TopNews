import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { getApiBase } from "../lib/apiBase";
import { CATEGORY_INSTANCES, pathPrefixForCategoryKey } from "../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";
import { ItemBountyPill } from "../components/commentProtocol/BountyBadge";

interface CrossHubItem {
  id?: string;
  _id?: string;
  title: string;
  emoji?: string;
  url?: string;
  author?: string;
  points?: number;
  comments?: number | string[];
  category?: string;
  createdAt?: string;
  bountyAmount?: number | null;
  bountyMint?: string | null;
  bountyAwardedTx?: string | null;
}

function titleForCategory(cat?: string): string {
  if (!cat) return "Crypto";
  return CATEGORY_INSTANCES.find((i) => i.categoryKey === cat)?.title ?? cat;
}

export default function TopAcrossHubsPage() {
  const [items, setItems] = useState<CrossHubItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${getApiBase()}/items/top-today?limit=60`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const rows = (await res.json()) as CrossHubItem[];
        if (!controller.signal.aborted) setItems(Array.isArray(rows) ? rows : []);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  return (
    <center>
      <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
        <tbody>
          <tr>
            <td style={{ backgroundColor: "#053eff" }}>
              <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                <tbody>
                  <tr>
                    <td style={{ lineHeight: "12pt", height: "18px" }}>
                      <span className="pagetop" style={{ color: "white" }}>
                        <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
                          <Link style={{ color: "white" }} to="/top">
                            TopNews Top Today
                          </Link>
                        </b>{" "}
                        <Link style={{ color: "white" }} to="/leaders">
                          leaders
                        </Link>
                        {" | "}
                        <Link style={{ color: "white" }} to="/search">
                          search
                        </Link>
                      </span>
                    </td>
                    <td style={{ textAlign: "right", paddingRight: "4px" }}>
                      <span className="pagetop" style={{ color: "white", display: "block" }}>
                        <HeaderMain />
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style={{ padding: "10px 12px" }}>
              {loading ? (
                <div style={{ fontSize: "12px", color: "#828282" }}>Loading top stories across all hubs...</div>
              ) : items.length === 0 ? (
                <div style={{ fontSize: "12px", color: "#828282" }}>No stories yet.</div>
              ) : (
                <table cellPadding="0" cellSpacing="0" width="100%">
                  <tbody>
                    {items.map((item, idx) => {
                      const id = String(item._id ?? item.id ?? idx);
                      const cat = item.category || "Crypto";
                      const prefix = pathPrefixForCategoryKey(cat);
                      const href = safeExternalHref(item.url);
                      const host = href ? stripToDomain(href) : "";
                      const commentCount = Array.isArray(item.comments)
                        ? item.comments.length
                        : Number(item.comments ?? 0);

                      return (
                        <tr key={id}>
                          <td style={{ paddingBottom: "8px" }}>
                            <div style={{ fontSize: "10pt" }}>
                              <span style={{ color: "#828282", marginRight: "6px" }}>{idx + 1}.</span>
                              {item.emoji ? <span style={{ marginRight: "4px" }}>{item.emoji}</span> : null}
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
                                <span style={{ fontSize: "8pt", color: "#828282", marginLeft: "5px" }}>
                                  ({host})
                                </span>
                              ) : null}
                              <ItemBountyPill
                                amount={item.bountyAmount}
                                mint={item.bountyMint}
                                awardedTx={item.bountyAwardedTx}
                              />
                            </div>
                            <div style={{ fontSize: "8pt", color: "#828282", paddingLeft: "20px", marginTop: "2px" }}>
                              {item.points ?? 0} points by{" "}
                              {item.author ? (
                                <Link to={`/user/${encodeURIComponent(item.author)}`} style={{ color: "#828282" }}>
                                  {item.author}
                                </Link>
                              ) : (
                                "anon"
                              )}{" "}
                              {timeSince(item.createdAt)} |{" "}
                              <Link to={prefix} style={{ color: "#053eff" }}>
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
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
