import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { NOTIFICATIONS_UPDATED_EVENT } from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";
import { timeSince } from "../lib/safeUrl";

interface NotificationRow {
  id: string;
  kind: string;
  actorUsername?: string | null;
  title: string;
  body?: string | null;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
}

function formatNotificationKind(n: NotificationRow): string {
  const k = (n.kind || "").toLowerCase();
  if (k === "prize_pool" || /daily prize pool/i.test(n.title || "")) {
    return "PRIZE POOL";
  }
  return k.replace(/_/g, " ").toUpperCase();
}

function notifyHeaderUnreadCount(rows: NotificationRow[]) {
  if (typeof window === "undefined") return;
  const unreadCount = rows.filter((r) => !r.readAt).length;
  window.dispatchEvent(
    new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: { unreadCount } }),
  );
}

export default function NotificationsPage() {
  const { authenticated, login, getAccessToken } = usePrivy();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!authenticated) {
        setItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) return;
        const res = await apiFetch("/notifications", {
          token,
          cache: "no-store",
          signal,
        });
        if (!res.ok) {
          if (!signal?.aborted) {
            setError(await extractApiError(res, `Failed to load notifications (${res.status})`));
          }
          return;
        }
        const rows = (await res.json()) as NotificationRow[];
        if (!signal?.aborted) {
          const list = Array.isArray(rows) ? rows : [];
          setItems(list);
          notifyHeaderUnreadCount(list);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!signal?.aborted) {
          setError("Network error loading notifications.");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [authenticated, getAccessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const markAllRead = async () => {
    setError(null);
    const prev = items;
    const nowIso = new Date().toISOString();
    const optimistic = prev.map((n) => ({ ...n, readAt: n.readAt || nowIso }));
    setItems(optimistic);
    notifyHeaderUnreadCount(optimistic);
    try {
      const token = await getAccessToken();
      if (!token) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        return;
      }
      const res = await apiFetch("/notifications/read-all", {
        method: "POST",
        token,
      });
      if (!res.ok) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        setError(await extractApiError(res, `Failed to mark notifications read (${res.status})`));
      }
    } catch {
      setItems(prev);
      notifyHeaderUnreadCount(prev);
      setError("Network error marking notifications read.");
    }
  };

  const dismissOne = async (id: string) => {
    setError(null);
    const prev = items;
    const optimistic = prev.filter((n) => n.id !== id);
    setItems(optimistic);
    notifyHeaderUnreadCount(optimistic);
    try {
      const token = await getAccessToken();
      if (!token) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        return;
      }
      const res = await apiFetch(`/notifications/${encodeURIComponent(id)}`, {
        method: "DELETE",
        token,
      });
      if (!res.ok) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        setError(await extractApiError(res, `Failed to dismiss notification (${res.status})`));
      }
    } catch {
      setItems(prev);
      notifyHeaderUnreadCount(prev);
      setError("Network error dismissing notification.");
    }
  };

  const dismissAll = async () => {
    setError(null);
    const prev = items;
    setItems([]);
    notifyHeaderUnreadCount([]);
    try {
      const token = await getAccessToken();
      if (!token) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        return;
      }
      const res = await apiFetch("/notifications", {
        method: "DELETE",
        token,
      });
      if (!res.ok) {
        setItems(prev);
        notifyHeaderUnreadCount(prev);
        setError(await extractApiError(res, `Failed to dismiss notifications (${res.status})`));
      }
    } catch {
      setItems(prev);
      notifyHeaderUnreadCount(prev);
      setError("Network error dismissing notifications.");
    }
  };

  return (
    <HnPageShell
      accentColor="#053eff"
      navLeft={
        <>
          <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
            <Link style={{ color: "white" }} to="/notifications">
              Notifications
            </Link>
          </b>{" "}
          <Link style={{ color: "white" }} to="/messages">
            messages
          </Link>
          {" | "}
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
      {!authenticated ? (
        <div>
          <p>Sign in to see your replies, prize pool payouts, USDC tips, bounties, and DM notifications.</p>
          <button type="button" onClick={login} style={{ cursor: "pointer" }}>
            Sign In
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", gap: "8px", flexWrap: "wrap" }}>
            <strong>Recent Notifications</strong>
            <div style={{ display: "flex", gap: "6px" }}>
              {items.some((i) => !i.readAt) && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  style={{ fontSize: "11px", padding: "3px 8px", cursor: "pointer" }}
                >
                  Mark all read
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => void dismissAll()}
                  style={{ fontSize: "11px", padding: "3px 8px", cursor: "pointer" }}
                >
                  Dismiss all
                </button>
              )}
            </div>
          </div>
          {error ? (
            <div style={{ color: "#c00", fontSize: "11px", marginBottom: "8px" }}>{error}</div>
          ) : null}
          {loading ? (
            <div style={{ color: "#828282" }}>Loading...</div>
          ) : items.length === 0 ? (
            <div style={{ color: "#828282" }}>No notifications yet.</div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: "10px",
                  marginBottom: "6px",
                  backgroundColor: n.readAt ? "#fff" : "#eef4ff",
                  border: "1px solid #e0e0e0",
                  borderRadius: "4px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                  <div>
                    <span
                      style={{
                        fontSize: "10px",
                        textTransform: "uppercase",
                        color: "#828282",
                        marginRight: "6px",
                      }}
                    >
                      [{formatNotificationKind(n)}]
                    </span>
                    {n.link && /^\/(?![/\\])/.test(n.link) ? (
                      <Link to={n.link} style={{ color: "#000", fontWeight: n.readAt ? 400 : 700 }}>
                        {n.title}
                      </Link>
                    ) : (
                      <span style={{ fontWeight: n.readAt ? 400 : 700 }}>{n.title}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                    <span style={{ fontSize: "10px", color: "#828282", whiteSpace: "nowrap" }}>
                      {timeSince(n.createdAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void dismissOne(n.id)}
                      title="Dismiss notification"
                      aria-label="Dismiss notification"
                      style={{
                        background: "none",
                        border: "1px solid #d0d7de",
                        borderRadius: "3px",
                        color: "#666",
                        fontSize: "11px",
                        lineHeight: 1,
                        padding: "2px 6px",
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                </div>
                {n.body && (
                  <div style={{ fontSize: "11px", color: "#555", marginTop: "4px" }}>{n.body}</div>
                )}
              </div>
            ))
          )}
        </>
      )}
    </HnPageShell>
  );
}
