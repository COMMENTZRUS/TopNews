import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CrossHubItemRow, type CrossHubItem } from "../components/category/CrossHubItemRow";
import { HnPageShell } from "../components/layout/HnPageShell";
import { getApiBase } from "../lib/apiBase";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";
import { isBootPrefetchFresh } from "../lib/feedPrefetch";

export default function TopAcrossHubsPage() {
  const [items, setItems] = useState<CrossHubItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Top Today | TopNews Network";
    return () => {
      document.title = "TopNews Network";
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let lastFetchAt = 0;
    let requestSeq = 0;
    setError(null);

    const loadTop = async (silent: boolean) => {
      const seq = ++requestSeq;
      lastFetchAt = Date.now();
      try {
        if (!silent && typeof window !== "undefined") {
          const win = window as Window & {
            __tnPrefetchTopToday?: { at?: number; promise?: Promise<CrossHubItem[] | null> };
          };
          const slot = win.__tnPrefetchTopToday;
          if (slot) {
            delete win.__tnPrefetchTopToday;
            if (slot.promise && isBootPrefetchFresh(slot.at)) {
              const prefetched = await slot.promise.catch(() => null);
              if (!controller.signal.aborted && seq === requestSeq && Array.isArray(prefetched)) {
                setError(null);
                setItems(prefetched);
                return;
              }
            }
          }
        }
        const res = await apiFetch("/items/top-today?limit=60", {
          cache: silent ? "no-store" : "default",
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== requestSeq) return;
        if (!res.ok) {
          if (!silent) {
            setError(await extractApiError(res, `Failed to load top stories (${res.status})`));
          }
          return;
        }
        const rows = (await res.json()) as CrossHubItem[];
        if (!controller.signal.aborted && seq === requestSeq) {
          setError(null);
          setItems(Array.isArray(rows) ? rows : []);
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || seq !== requestSeq) return;
        if (!silent) {
          setError("Network error loading top stories.");
        }
      } finally {
        if (!silent && !controller.signal.aborted && seq === requestSeq) setLoading(false);
      }
    };

    void loadTop(false);

    let eventSource: EventSource | null = null;
    let hadStreamDisconnect = false;
    let feedDebounceTimer: number | undefined;
    const canStream = typeof EventSource !== "undefined" && import.meta.env.MODE !== "test";
    const clearFeedDebounce = () => {
      if (feedDebounceTimer !== undefined) {
        window.clearTimeout(feedDebounceTimer);
        feedDebounceTimer = undefined;
      }
    };
    const closeStream = () => {
      clearFeedDebounce();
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
        es.onopen = () => {
          const wasReconnect = hadStreamDisconnect;
          hadStreamDisconnect = false;
          if (wasReconnect && !controller.signal.aborted) {
            void loadTop(true);
          }
        };
        es.addEventListener("feed", () => {
          if (controller.signal.aborted) return;
          clearFeedDebounce();
          feedDebounceTimer = window.setTimeout(() => {
            feedDebounceTimer = undefined;
            if (!controller.signal.aborted) {
              void loadTop(true);
            }
          }, 500);
        });
        es.onerror = () => {
          hadStreamDisconnect = true;
          if (es.readyState === EventSource.CLOSED) {
            try {
              es.close();
            } catch {
              /* ignore */
            }
            if (eventSource === es) {
              eventSource = null;
            }
          }
        };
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
      footerMode="compact"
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
