import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { getApiBase } from "../lib/apiBase";
import { itemThreadHref, pathPrefixForCategoryKey } from "../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";

interface SubmissionItem {
  _id?: string;
  id?: string;
  title?: string;
  url?: string;
  points?: number;
  author?: string;
  category?: string;
  createdAt?: string;
}

function CryptoUserSubmissions() {
  const selectedUser = localStorage.getItem("SelectedUser") || localStorage.getItem("username") || "";
  const [items, setItems] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedUser) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const userRes = await fetch(
          `${getApiBase()}/users/findProtected/${encodeURIComponent(selectedUser)}`,
          { signal: controller.signal },
        );
        if (!userRes.ok) return;
        const userDoc = (await userRes.json()) as { submissions?: string[] } | null;
        const ids = Array.isArray(userDoc?.submissions) ? userDoc.submissions : [];
        if (ids.length === 0) return;

        const itemsRes = await fetch(`${getApiBase()}/items/items/findbyIds`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: ids }),
          signal: controller.signal,
        });
        if (itemsRes.ok) {
          const data = (await itemsRes.json()) as SubmissionItem[];
          if (!controller.signal.aborted) setItems(Array.isArray(data) ? data : []);
        }
      } catch {
        /* ignore */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [selectedUser]);

  return (
    <div id="root">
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
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to="/crypto">Crypto</Link>{" "}
                          </b>
                          <Link to="/crypto/new" style={{ color: "white" }}>new</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/comments">comments</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/ask">ask</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/show">show</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/jobs">jobs</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/submit" rel="nofollow">submit</Link>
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
            <tr id="pagespace" style={{ height: "10px" }} />
            <tr>
              <td style={{ padding: "8px 16px" }}>
                <div style={{ marginBottom: "10px", fontWeight: 600 }}>
                  {selectedUser ? `${selectedUser}'s Submissions` : "Submissions"}
                </div>
                {loading ? (
                  <div>Loading submissions...</div>
                ) : items.length === 0 ? (
                  <div>No submissions found.</div>
                ) : (
                  items.map((item, idx) => {
                    const rowId = String(item._id ?? item.id ?? idx);
                    const safeUrl = safeExternalHref(item.url);
                    const domain = safeUrl ? stripToDomain(safeUrl) : "";
                    const prefix = pathPrefixForCategoryKey(item.category ?? "Crypto");
                    return (
                      <div key={rowId} style={{ marginBottom: "10px" }}>
                        <div>
                          {idx + 1}.{" "}
                          {safeUrl ? (
                            <a href={safeUrl} rel="noopener noreferrer nofollow ugc" style={{ color: "black" }}>
                              {item.title}
                            </a>
                          ) : (
                            <Link to={itemThreadHref(prefix, rowId)} style={{ color: "black" }}>
                              {item.title}
                            </Link>
                          )}{" "}
                          <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
                        </div>
                        <div className="subline" style={{ fontSize: "10px", marginLeft: "18px" }}>
                          {item.points ?? 0} points | {timeSince(item.createdAt)} |{" "}
                          <Link to={itemThreadHref(prefix, rowId)}>comments</Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing="0" cellPadding="1">
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: "#053eff" }} />
                    </tr>
                  </tbody>
                </table>
                <br />
                <center style={{ fontSize: "8px" }}>
                  The MIT License (MIT) · Copyright (c) 2024 Y Combinator Hacker News
                </center>
              </td>
            </tr>
          </tbody>
        </table>
      </center>
    </div>
  );
}

export default CryptoUserSubmissions;
