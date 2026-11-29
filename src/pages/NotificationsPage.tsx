import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";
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

export default function NotificationsPage() {
  const { authenticated, login, getAccessToken } = usePrivy();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${getApiBase()}/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (res.ok) {
        const rows = (await res.json()) as NotificationRow[];
        setItems(Array.isArray(rows) ? rows : []);
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated, getAccessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const markAllRead = async () => {
    const token = await getAccessToken();
    if (!token) return;
    await fetch(`${getApiBase()}/notifications/read-all`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })));
  };

  const dismissOne = async (id: string) => {
    const token = await getAccessToken();
    if (!token) return;
    setItems((prev) => prev.filter((n) => n.id !== id));
    await fetch(`${getApiBase()}/notifications/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  };

  const dismissAll = async () => {
    const token = await getAccessToken();
    if (!token) return;
    setItems([]);
    await fetch(`${getApiBase()}/notifications`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  };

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
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
