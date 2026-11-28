import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import HeaderMain from "./header";
import { getApiBase } from "../lib/apiBase";
import { CATEGORY_INSTANCES, pathPrefixForCategoryKey } from "../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";

interface SearchItem {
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
}

function titleForCategory(cat?: string): string {
  if (!cat) return "Crypto";
  return CATEGORY_INSTANCES.find((i) => i.categoryKey === cat)?.title ?? cat;
}

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get("q") || "";
  const [queryInput, setQueryInput] = useState(initialQ);
  const [results, setResults] = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = (searchParams.get("q") || "").trim();
    setQueryInput(q);
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        const res = await fetch(
          `${getApiBase()}/items/search?q=${encodeURIComponent(q)}&limit=50`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const rows = (await res.json()) as SearchItem[];
        if (!controller.signal.aborted) setResults(Array.isArray(rows) ? rows : []);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [searchParams]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = queryInput.trim();
    setSearchParams(clean ? { q: clean } : {});
  };

  const activeQuery = (searchParams.get("q") || "").trim();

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
                          <Link style={{ color: "white" }} to="/search">
                            Search TopNews
                          </Link>
                        </b>{" "}
                        <Link style={{ color: "white" }} to="/top">
                          top
                        </Link>
                        {" | "}
                        <Link style={{ color: "white" }} to="/leaders">
                          leaders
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
            <td style={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}>
              <form onSubmit={handleSubmit} style={{ marginBottom: "14px", display: "flex", gap: "6px" }}>
                <input
                  type="search"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Search headlines, URLs, or authors across all hubs..."
                  style={{ flex: 1, maxWidth: "460px", padding: "5px 8px", fontSize: "12px" }}
                />
                <button type="submit" style={{ padding: "5px 12px", fontSize: "12px", cursor: "pointer" }}>
                  Search
                </button>
              </form>

              {loading ? (
                <div style={{ color: "#828282" }}>Searching...</div>
              ) : !activeQuery ? (
                <div style={{ color: "#828282" }}>Enter at least 2 characters to search across TopNews.</div>
              ) : results.length === 0 ? (
                <div style={{ color: "#828282" }}>No matches for &ldquo;{activeQuery}&rdquo;.</div>
              ) : (
                results.map((item, idx) => {
                  const id = String(item._id ?? item.id ?? idx);
                  const cat = item.category || "Crypto";
                  const prefix = pathPrefixForCategoryKey(cat);
                  const href = safeExternalHref(item.url);
                  const host = href ? stripToDomain(href) : "";
                  const commentCount = Array.isArray(item.comments)
                    ? item.comments.length
                    : Number(item.comments ?? 0);
                  return (
                    <div key={id} style={{ marginBottom: "10px" }}>
                      <div>
                        <span style={{ color: "#828282", marginRight: "6px" }}>{idx + 1}.</span>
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
                          <span style={{ fontSize: "10px", color: "#828282", marginLeft: "5px" }}>({host})</span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: "10px", color: "#828282", paddingLeft: "18px", marginTop: "2px" }}>
                        {item.points ?? 0} points by {item.author || "anon"} {timeSince(item.createdAt)} |{" "}
                        <Link to={prefix} style={{ color: "#053eff" }}>
                          [{titleForCategory(cat)}]
                        </Link>{" "}
                        |{" "}
                        <Link
                          to={itemThreadHref(prefix, id)}
                          onClick={() => primeItemThreadNavigation(prefix, cat, id)}
                          style={{ color: "#828282" }}
                        >
                          {commentCount} comments
                        </Link>
                      </div>
                    </div>
                  );
                })
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
