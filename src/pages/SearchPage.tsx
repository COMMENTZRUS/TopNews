import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CrossHubItemRow, type CrossHubItem } from "../components/category/CrossHubItemRow";
import { HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";
import { isBootPrefetchFresh } from "../lib/feedPrefetch";

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get("q") || "";
  const [queryInput, setQueryInput] = useState(initialQ);
  const [results, setResults] = useState<CrossHubItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeQuery = (searchParams.get("q") || "").trim();

  useEffect(() => {
    document.title = activeQuery
      ? `Search: ${activeQuery} | TopNews Network`
      : "Search | TopNews Network";
    return () => {
      document.title = "TopNews Network";
    };
  }, [activeQuery]);

  useEffect(() => {
    const q = (searchParams.get("q") || "").trim();
    setQueryInput(q);
    setError(null);
    if (q.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        if (typeof window !== "undefined") {
          const win = window as Window & {
            __tnPrefetchSearch?: {
              q?: string;
              at?: number;
              promise?: Promise<CrossHubItem[] | null>;
            };
          };
          const slot = win.__tnPrefetchSearch;
          if (slot && !isBootPrefetchFresh(slot.at)) {
            delete win.__tnPrefetchSearch;
          } else if (slot && slot.q === q && slot.promise) {
            delete win.__tnPrefetchSearch;
            const prefetched = await slot.promise.catch(() => null);
            if (!controller.signal.aborted && Array.isArray(prefetched)) {
              setResults(prefetched);
              return;
            }
          }
        }
        const res = await apiFetch(
          `/items/search?q=${encodeURIComponent(q)}&limit=50`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setResults([]);
            setError(await extractApiError(res, `Search failed (${res.status})`));
          }
          return;
        }
        const rows = (await res.json()) as CrossHubItem[];
        if (!controller.signal.aborted) setResults(Array.isArray(rows) ? rows : []);
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setResults([]);
          setError("Network error while searching.");
        }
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

  return (
    <HnPageShell
      accentColor="#053eff"
      pageHeading="Search TopNews"
      footerMode="compact"
      navLeft={
        <>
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
        </>
      }
      contentStyle={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}
    >
      <form onSubmit={handleSubmit} style={{ marginBottom: "14px", display: "flex", gap: "6px" }}>
        <input
          type="search"
          aria-label="Search TopNews"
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
      ) : error ? (
        <div style={{ color: "#c00" }}>{error}</div>
      ) : activeQuery.length < 2 ? (
        <div style={{ color: "#828282" }}>Enter at least 2 characters to search across TopNews.</div>
      ) : results.length === 0 ? (
        <div style={{ color: "#828282" }}>No matches for &ldquo;{activeQuery}&rdquo;.</div>
      ) : (
        results.map((item, idx) => (
          <CrossHubItemRow
            key={String(item._id ?? item.id ?? idx)}
            item={item}
            index={idx}
          />
        ))
      )}
    </HnPageShell>
  );
}
