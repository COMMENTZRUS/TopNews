import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";
import { timeSince } from "../lib/safeUrl";

interface AdminOverview {
  stats: {
    userCount: number;
    og69Holders: number;
    totalReputationUsdc: number;
    totalTipJarUsdc: number;
    totalCommentEarningsUsdc: number;
    pendingWithdrawals: number;
    prizePoolFeesUsdc?: number;
    totalRevenueUsdc?: number;
    totalPrizePoolReserveUsdc?: number;
    totalPrizePoolDonatedUsdc?: number;
    totalPrizePoolDistributedUsdc?: number;
    uncollectedPrizeEarningsUsdc?: number;
  };
  revenueLedger?: {
    eventCount: number;
    feeBps: number;
    poolShareBps: number;
    settledOnChainUsdc: number;
    pendingSweepUsdc: number;
    solanaRevenueUsdc: number;
    ethereumRevenueUsdc: number;
  };
  wallets?: {
    revenueSolanaAddress?: string | null;
    revenueEthereumAddress?: string | null;
    reserveSolanaAddress?: string | null;
    reserveEthereumAddress?: string | null;
  };
  withdrawals: Array<{
    id: string;
    username: string;
    email?: string | null;
    amountUsdc: number;
    chain: string;
    destinationAddress: string;
    status: string;
    payoutTxHash?: string | null;
    createdAt: string;
  }>;
  items: Array<{
    id: string;
    title: string;
    category: string;
    author: string;
    points: number;
    isFlagged: number;
    createdAt: string;
  }>;
}

export default function AdminPage() {
  const { authenticated, login, getAccessToken } = usePrivy();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [txDrafts, setTxDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [distMsg, setDistMsg] = useState<string | null>(null);

  const runDailyDistribution = async () => {
    setBusyId("distribute");
    setDistMsg(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${getApiBase()}/admin/pools/distribute`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => null)) as {
        epochDate?: string;
        processed?: number;
        results?: Array<{ status: string }>;
      } | null;
      if (res.ok && json) {
        const distributed = (json.results ?? []).filter((r) => r.status === "distributed").length;
        setDistMsg(
          `Epoch ${json.epochDate || "today"}: checked ${json.processed ?? 0} funded pools, distributed ${distributed}.`,
        );
        await load();
      } else {
        setDistMsg(`Distribution failed (${res.status})`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const load = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${getApiBase()}/admin/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 403) {
        setError("Access denied — owner admin account required.");
        setData(null);
        return;
      }
      if (!res.ok) {
        setError(`Failed to load admin dashboard (${res.status})`);
        return;
      }
      const json = (await res.json()) as AdminOverview;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [authenticated, getAccessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const resolveWithdrawal = async (id: string, status: "completed" | "rejected") => {
    setBusyId(id);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${getApiBase()}/admin/withdrawals/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status,
          payoutTxHash: txDrafts[id]?.trim() || undefined,
        }),
      });
      if (res.ok) await load();
    } finally {
      setBusyId(null);
    }
  };

  const toggleFlag = async (id: string, nextFlag: 0 | 1) => {
    setBusyId(id);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await fetch(`${getApiBase()}/admin/items/${encodeURIComponent(id)}/flag`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isFlagged: nextFlag }),
      });
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const deleteItem = async (id: string) => {
    if (!window.confirm("Permanently delete this post?")) return;
    setBusyId(id);
    try {
      const token = await getAccessToken();
      if (!token) return;
      await fetch(`${getApiBase()}/admin/items/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <center>
      <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
        <tbody>
          <tr>
            <td style={{ backgroundColor: "#111" }}>
              <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                <tbody>
                  <tr>
                    <td style={{ lineHeight: "12pt", height: "18px" }}>
                      <span className="pagetop" style={{ color: "white" }}>
                        <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
                          TopNews Owner Admin
                        </b>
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
                  <p>Sign in with your owner account to access TopNews Admin.</p>
                  <button type="button" onClick={login} style={{ cursor: "pointer" }}>
                    Sign In
                  </button>
                </div>
              ) : loading ? (
                <div style={{ color: "#828282" }}>Loading...</div>
              ) : error ? (
                <div style={{ color: "#c00" }}>{error}</div>
              ) : data ? (
                <>
                  {/* TopNews Revenue vs. User & Prize Pool Reserves */}
                  <div style={{ marginBottom: "14px" }}>
                    <div style={{ fontWeight: 700, fontSize: "12px", color: "#0d7a4f", marginBottom: "6px" }}>
                      TopNews Revenue (Privy Revenue Wallets)
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "8px" }}>
                      <div style={{ background: "#fff", border: "1px solid #a7dfc4", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#0d7a4f" }}>Total Revenue (100% Rep + 3.5% Fees)</div>
                        <strong style={{ color: "#0d7a4f" }}>
                          ${(data.stats.totalRevenueUsdc ?? data.stats.totalReputationUsdc).toFixed(2)} USDC
                        </strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Reputation Purchases (100% Revenue)</div>
                        <strong>${data.stats.totalReputationUsdc.toFixed(2)} USDC</strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Prize Pool Fees (3.5% Revenue)</div>
                        <strong>${(data.stats.prizePoolFeesUsdc ?? 0).toFixed(2)} USDC</strong>
                      </div>
                      {data.revenueLedger && (
                        <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                          <div style={{ fontSize: "10px", color: "#828282" }}>
                            Ledger ({data.revenueLedger.eventCount} events)
                          </div>
                          <strong>
                            ${data.revenueLedger.settledOnChainUsdc.toFixed(2)} settled
                            {data.revenueLedger.pendingSweepUsdc > 0
                              ? ` · $${data.revenueLedger.pendingSweepUsdc.toFixed(2)} pending`
                              : ""}
                          </strong>
                        </div>
                      )}
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Users / OG69</div>
                        <strong>
                          {data.stats.userCount} / {data.stats.og69Holders} OG69
                        </strong>
                      </div>
                    </div>
                    {data.wallets && (
                      <div style={{ fontSize: "10px", color: "#555", marginBottom: "12px", wordBreak: "break-all" }}>
                        <strong>Revenue Wallets:</strong> SOL <code>{data.wallets.revenueSolanaAddress || "unset"}</code> · ETH{" "}
                        <code>{data.wallets.revenueEthereumAddress || "unset"}</code>
                      </div>
                    )}

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "8px",
                        marginBottom: "6px",
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: "12px", color: "#053eff" }}>
                        User &amp; Prize Pool Reserves (Privy Reserve Wallets — Non-Revenue)
                      </span>
                      <button
                        type="button"
                        disabled={busyId === "distribute"}
                        onClick={() => void runDailyDistribution()}
                        style={{
                          fontSize: "11px",
                          padding: "4px 10px",
                          cursor: busyId === "distribute" ? "wait" : "pointer",
                          backgroundColor: "#053eff",
                          color: "#fff",
                          border: "none",
                          borderRadius: "3px",
                          fontWeight: 700,
                        }}
                      >
                        {busyId === "distribute" ? "Distributing..." : "Run Daily 1% Pool Distribution"}
                      </button>
                    </div>
                    {distMsg && (
                      <div style={{ fontSize: "11px", color: "#0d7a4f", marginBottom: "6px", fontWeight: 600 }}>
                        {distMsg}
                      </div>
                    )}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "8px" }}>
                      <div style={{ background: "#fff", border: "1px solid #b8c9ff", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#053eff" }}>27-Board Prize Pools (96.5% Reserve)</div>
                        <strong>${(data.stats.totalPrizePoolReserveUsdc ?? 0).toFixed(2)} USDC</strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Uncollected Prize Payouts</div>
                        <strong>${(data.stats.uncollectedPrizeEarningsUsdc ?? 0).toFixed(2)} USDC</strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Tip Jar Pool</div>
                        <strong>${data.stats.totalTipJarUsdc.toFixed(2)} USDC</strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Comment Earnings (Withdrawable)</div>
                        <strong>${data.stats.totalCommentEarningsUsdc.toFixed(2)} USDC</strong>
                      </div>
                      <div style={{ background: "#fff", border: "1px solid #ddd", padding: "10px", borderRadius: "6px" }}>
                        <div style={{ fontSize: "10px", color: "#828282" }}>Pending Withdrawals</div>
                        <strong style={{ color: data.stats.pendingWithdrawals > 0 ? "#c00" : "#0d7a4f" }}>
                          {data.stats.pendingWithdrawals}
                        </strong>
                      </div>
                    </div>
                    {data.wallets && (
                      <div style={{ fontSize: "10px", color: "#555", wordBreak: "break-all" }}>
                        <strong>Reserve Wallets:</strong> SOL <code>{data.wallets.reserveSolanaAddress || "unset"}</code> · ETH{" "}
                        <code>{data.wallets.reserveEthereumAddress || "unset"}</code>
                      </div>
                    )}
                  </div>

                  {/* Withdrawals Table */}
                  <h3 style={{ fontSize: "13px", margin: "0 0 8px" }}>USDC Withdrawal Requests</h3>
                  {data.withdrawals.length === 0 ? (
                    <div style={{ color: "#828282", marginBottom: "18px" }}>No withdrawal requests yet.</div>
                  ) : (
                    <div style={{ overflowX: "auto", marginBottom: "20px" }}>
                      <table cellPadding={6} cellSpacing={0} style={{ width: "100%", background: "#fff", border: "1px solid #ddd", fontSize: "11px" }}>
                        <thead>
                          <tr style={{ textAlign: "left", background: "#f0f4f4" }}>
                            <th>User</th>
                            <th>Amount</th>
                            <th>Chain &amp; Address</th>
                            <th>Status</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.withdrawals.map((w) => (
                            <tr key={w.id} style={{ borderTop: "1px solid #eee" }}>
                              <td>
                                <strong>{w.username}</strong>
                                <div style={{ fontSize: "10px", color: "#828282" }}>{timeSince(w.createdAt)}</div>
                              </td>
                              <td>
                                <strong>${w.amountUsdc.toFixed(2)} USDC</strong>
                              </td>
                              <td style={{ wordBreak: "break-all" }}>
                                <span style={{ textTransform: "uppercase", fontWeight: 700 }}>{w.chain}</span>:{" "}
                                <code>{w.destinationAddress}</code>
                              </td>
                              <td>
                                <strong>{w.status}</strong>
                                {w.payoutTxHash ? (
                                  <div style={{ fontSize: "10px", color: "#666" }}>{w.payoutTxHash.slice(0, 14)}…</div>
                                ) : null}
                              </td>
                              <td>
                                {w.status === "pending" ? (
                                  <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                    <input
                                      type="text"
                                      placeholder="Payout tx hash"
                                      value={txDrafts[w.id] || ""}
                                      onChange={(e) =>
                                        setTxDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))
                                      }
                                      style={{ fontSize: "10px", width: "130px" }}
                                    />
                                    <button
                                      type="button"
                                      disabled={busyId === w.id}
                                      onClick={() => void resolveWithdrawal(w.id, "completed")}
                                      style={{ fontSize: "10px", cursor: "pointer" }}
                                    >
                                      Mark Paid
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyId === w.id}
                                      onClick={() => void resolveWithdrawal(w.id, "rejected")}
                                      style={{ fontSize: "10px", color: "#c00", cursor: "pointer" }}
                                    >
                                      Reject &amp; Refund
                                    </button>
                                  </div>
                                ) : (
                                  <span style={{ color: "#828282" }}>—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Moderation Table */}
                  <h3 style={{ fontSize: "13px", margin: "0 0 8px" }}>Recent &amp; Flagged Posts</h3>
                  <div style={{ overflowX: "auto" }}>
                    <table cellPadding={6} cellSpacing={0} style={{ width: "100%", background: "#fff", border: "1px solid #ddd", fontSize: "11px" }}>
                      <thead>
                        <tr style={{ textAlign: "left", background: "#f0f4f4" }}>
                          <th>Post</th>
                          <th>Hub</th>
                          <th>Author</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((item) => (
                          <tr key={item.id} style={{ borderTop: "1px solid #eee" }}>
                            <td>
                              {item.isFlagged ? <strong style={{ color: "#c00" }}>[FLAGGED] </strong> : null}
                              {item.title}
                            </td>
                            <td>{item.category}</td>
                            <td>
                              <Link to={`/user/${encodeURIComponent(item.author)}`}>{item.author}</Link>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void toggleFlag(item.id, item.isFlagged ? 0 : 1)}
                                style={{ fontSize: "10px", marginRight: "4px", cursor: "pointer" }}
                              >
                                {item.isFlagged ? "Unflag" : "Flag"}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void deleteItem(item.id)}
                                style={{ fontSize: "10px", color: "#c00", cursor: "pointer" }}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
