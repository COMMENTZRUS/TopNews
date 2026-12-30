import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CrossHubItemRow, type CrossHubItem } from "../components/category/CrossHubItemRow";
import { HnPageShell } from "../components/layout/HnPageShell";
import { getApiBase } from "../lib/apiBase";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";

export default function TopAcrossHubsPage() {
  const [items, setItems] = useState<CrossHubItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let lastFetchAt = 0;
    setError(null);

    const loadTop = async (silent: boolean) => {
      lastFetchAt = Date.now();
      try {
        if (!silent && typeof window !== "undefined") {
          const win = window as Window & {
            __tnPrefetchTopToday?: { promise?: Promise<CrossHubItem[] | null> };
          };
          const slot = win.__tnPrefetchTopToday;
          if (slot?.promise) {
            delete win.__tnPrefetchTopToday;
            const prefetched = await slot.promise.catch(() => null);
            if (!controller.signal.aborted && Array.isArray(prefetched)) {
              setError(null);
              setItems(prefetched);
              return;
            }
          }
        }
        const res = await apiFetch("/items/top-today?limit=60", {
          cache: silent ? "no-store" : "default",
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!silent && !controller.signal.aborted) {
            setError(await extractApiError(res, `Failed to load top stories (${res.status})`));
          }
          return;
        }
        const rows = (await res.json()) as CrossHubItem[];
        if (!controller.signal.aborted) {
          setError(null);
          setItems(Array.isArray(rows) ? rows : []);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!silent && !controller.signal.aborted) {
          setError("Network error loading top stories.");
        }
      } finally {
        if (!silent && !controller.signal.aborted) setLoading(false);
      }
    };

    void loadTop(false);

    let eventSource: EventSource | null = null;
    const canStream = typeof EventSource !== "undefined" && import.meta.env.MODE !== "test";
    const closeStream = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };
    const openStream = () => {
      if (!canStream || controller.signal.aborted || eventSource) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      try {
        const es = new EventSource(`${getApiBase()}/items/stream`);
        es.addEventListener("feed", () => {
          if (!controller.signal.aborted) void loadTop(true);
        });
        eventSource = es;
      } catch {
        /* fallback to focus refresh */
      }
    };
    openStream();

    const onActive = () => {
      if (controller.signal.aborted) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        closeStream();
        return;
      }
      openStream();
      if (Date.now() - lastFetchAt < 5_000) return;
      void loadTop(true);
    };
    window.addEventListener("focus", onActive);
    document.addEventListener("visibilitychange", onActive);

    return () => {
      controller.abort();
      closeStream();
      window.removeEventListener("focus", onActive);
      document.removeEventListener("visibilitychange", onActive);
    };
  }, []);

  return (
    <HnPageShell
      accentColor="#053eff"
      pageHeading="TopNews Top Today"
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
