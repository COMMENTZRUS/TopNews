import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CrossHubItemRow, type CrossHubItem } from "../components/category/CrossHubItemRow";
import { HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";

export default function TopAcrossHubsPage() {
  const [items, setItems] = useState<CrossHubItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    void (async () => {
      try {
        const res = await apiFetch("/items/top-today?limit=60", {
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setError(await extractApiError(res, `Failed to load top stories (${res.status})`));
          }
          return;
        }
        const rows = (await res.json()) as CrossHubItem[];
        if (!controller.signal.aborted) setItems(Array.isArray(rows) ? rows : []);
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setError("Network error loading top stories.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  return (
    <HnPageShell
      accentColor="#053eff"
      navLeft={
        <>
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
        </>
      }
      contentStyle={{ padding: "10px 12px" }}
    >
      {loading ? (
        <div style={{ fontSize: "12px", color: "#828282" }}>Loading top stories across all hubs...</div>
      ) : error ? (
        <div style={{ fontSize: "12px", color: "#c00" }}>{error}</div>
      ) : items.length === 0 ? (
        <div style={{ fontSize: "12px", color: "#828282" }}>No stories yet.</div>
      ) : (
        <table cellPadding={0} cellSpacing={0} width="100%">
          <tbody>
            {items.map((item, idx) => (
              <CrossHubItemRow
                key={String(item._id ?? item.id ?? idx)}
                item={item}
                index={idx}
                showEmoji
                showBounty
                linkAuthor
                asTableRow
              />
            ))}
          </tbody>
        </table>
      )}
    </HnPageShell>
  );
}
