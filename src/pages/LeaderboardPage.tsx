import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { getApiBase } from "../lib/apiBase";
import { Og69Badge } from "../components/Og69Badge";

interface LeaderRow {
  username: string;
  reputationUsdc: number;
  karma: number;
  totalTipsEarnedUsdc: number;
  og69Verified: boolean;
  createdAt: string;
}

interface LeaderboardPayload {
  byReputation: LeaderRow[];
  byKarma: LeaderRow[];
  byTipsEarned: LeaderRow[];
}

type LeaderTab = "reputation" | "karma" | "tips";

export default function LeaderboardPage() {
  const [data, setData] = useState<LeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<LeaderTab>("reputation");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${getApiBase()}/wallets/leaderboard`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as LeaderboardPayload;
        if (!controller.signal.aborted) setData(json);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const rows =
    tab === "reputation"
      ? data?.byReputation ?? []
      : tab === "karma"
        ? data?.byKarma ?? []
        : data?.byTipsEarned ?? [];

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
                          <Link style={{ color: "white" }} to="/leaders">
                            Leaders
                          </Link>
                        </b>{" "}
                        <Link style={{ color: "white" }} to="/top">
                          top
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
            <td style={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}>
              <div style={{ display: "flex", gap: "12px", marginBottom: "12px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setTab("reputation")}
                  style={{
                    fontWeight: tab === "reputation" ? 700 : 400,
                    textDecoration: tab === "reputation" ? "underline" : "none",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "12px",
                    padding: 0,
                  }}
                >
                  Top Reputation ($USDC)
                </button>
                <span>|</span>
                <button
                  type="button"
                  onClick={() => setTab("karma")}
                  style={{
                    fontWeight: tab === "karma" ? 700 : 400,
                    textDecoration: tab === "karma" ? "underline" : "none",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "12px",
                    padding: 0,
                  }}
                >
                  Top Karma
                </button>
                <span>|</span>
                <button
                  type="button"
                  onClick={() => setTab("tips")}
                  style={{
                    fontWeight: tab === "tips" ? 700 : 400,
                    textDecoration: tab === "tips" ? "underline" : "none",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "12px",
                    padding: 0,
                  }}
                >
                  Most Tipped ($USDC)
                </button>
              </div>

              {loading ? (
                <div style={{ color: "#828282" }}>Loading leaderboard...</div>
              ) : rows.length === 0 ? (
                <div style={{ color: "#828282" }}>No ranked users yet.</div>
              ) : (
                <table cellPadding={4} cellSpacing={0} style={{ width: "100%", maxWidth: "680px" }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: "#828282", fontSize: "11px" }}>
                      <th>#</th>
                      <th>User</th>
                      <th>Reputation</th>
                      <th>Karma</th>
                      <th>Tips Earned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((u, idx) => (
                      <tr key={u.username} style={{ borderTop: "1px solid #e8eded" }}>
                        <td style={{ color: "#828282" }}>{idx + 1}.</td>
                        <td>
                          <Link
                            to={`/user/${encodeURIComponent(u.username)}`}
                            style={{ color: "#000", textDecoration: "none", fontWeight: idx < 3 ? 700 : 400 }}
                          >
                            {u.username}
                          </Link>
                          <Og69Badge verified={u.og69Verified} />
                        </td>
                        <td style={{ color: "#053eff" }}>${u.reputationUsdc.toFixed(2)}</td>
                        <td>{u.karma}</td>
                        <td style={{ color: "#0d7a4f" }}>${u.totalTipsEarnedUsdc.toFixed(2)}</td>
                      </tr>
                    ))}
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
