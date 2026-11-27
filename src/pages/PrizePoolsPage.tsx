import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";

interface PoolRow {
  id: string;
  categoryKey: string;
  label: string;
  pathPrefix: string;
  accent: string;
  hub: "main" | "denizen" | "degen";
  dailyDistributionBps: number;
  topN: number;
  solanaBalanceMicroUsdc: string;
  ethBalanceMicroUsdc: string;
  totalBalanceMicroUsdc: string;
  dailyPayoutMicroUsdc: string;
  totalDonatedMicroUsdc: string;
  totalDistributedMicroUsdc: string;
  solanaSplitterPda?: string | null;
  solanaVaultAta?: string | null;
}

interface PoolsListPayload {
  boardCount: number;
  totalBoardsInNetwork: number;
  totalBalanceMicroUsdc: string;
  totalDailyPayoutMicroUsdc: string;
  totalDistributedMicroUsdc: string;
  poolShareBps: number;
  protocolFeeBps: number;
  pools: PoolRow[];
}

function fmtMicroUsdc(microStr: string | bigint): string {
  const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
  const whole = raw / 1_000_000n;
  const frac = raw % 1_000_000n;
  const cents = frac / 10_000n;
  if (whole === 0n && cents === 0n && frac > 0n) {
    return `$0.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
  }
  return `$${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
}

export default function PrizePoolsPage() {
  const { authenticated, getAccessToken } = usePrivy();
  const [data, setData] = useState<PoolsListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [hubFilter, setHubFilter] = useState<"all" | "main" | "denizen" | "degen">("all");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const headers: Record<string, string> = {};
        if (authenticated) {
          const token = await getAccessToken().catch(() => null);
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch(`${getApiBase()}/pools`, {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as PoolsListPayload;
        if (!controller.signal.aborted) setData(json);
      } catch {
        /* ignore */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  const visiblePools = (data?.pools ?? []).filter(
    (p) => hubFilter === "all" || p.hub === hubFilter,
  );

  return (
    <center>
      <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
        <tbody>
          <tr>
            <td style={{ backgroundColor: "#0d7a4f" }}>
              <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                <tbody>
                  <tr>
                    <td style={{ lineHeight: "12pt", height: "18px" }}>
                      <span className="pagetop" style={{ color: "white" }}>
                        <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
                          TopNews Prize Pools (27 Boards)
                        </b>
                        {" | "}
                        <Link to="/top" style={{ color: "white" }}>Top Today</Link>
                        {" | "}
                        <Link to="/leaders" style={{ color: "white" }}>Leaders</Link>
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
              <div style={{ marginBottom: "12px", color: "#444", lineHeight: 1.5 }}>
                Every one of TopNews&apos;s 27 discussion boards has its own dual-chain USDC Prize Pool (Solana &amp; Ethereum).{" "}
                <strong>96.5%</strong> of every donation funds the board&apos;s prize pool reserve and{" "}
                <strong>3.5%</strong> supports TopNews. Each pool distributes <strong>1% per day</strong> equally across the{" "}
                <strong>Top 30 contributors</strong> of the day (headline posts, upvotes, comments &amp; replies — paid at 3:00 AM EST / Midnight PST).
              </div>

              {loading ? (
                <div style={{ color: "#828282" }}>Loading prize pools...</div>
              ) : !data ? (
                <div style={{ color: "#c00" }}>Could not load prize pools.</div>
              ) : (
                <>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
                    <div style={{ background: "#fff", border: "1px solid #d5dede", borderRadius: "5px", padding: "8px 12px" }}>
                      <div style={{ fontSize: "10px", color: "#666" }}>Total Active Prize Pools</div>
                      <strong style={{ fontSize: "16px", color: "#0d7a4f" }}>
                        {fmtMicroUsdc(data.totalBalanceMicroUsdc)} USDC
                      </strong>
                    </div>
                    <div style={{ background: "#fff", border: "1px solid #d5dede", borderRadius: "5px", padding: "8px 12px" }}>
                      <div style={{ fontSize: "10px", color: "#666" }}>Daily 1% Payouts</div>
                      <strong style={{ fontSize: "16px", color: "#111" }}>
                        {fmtMicroUsdc(data.totalDailyPayoutMicroUsdc)}/day
                      </strong>
                    </div>
                    <div style={{ background: "#fff", border: "1px solid #d5dede", borderRadius: "5px", padding: "8px 12px" }}>
                      <div style={{ fontSize: "10px", color: "#666" }}>Total Distributed to Commenters</div>
                      <strong style={{ fontSize: "16px", color: "#053eff" }}>
                        {fmtMicroUsdc(data.totalDistributedMicroUsdc)} USDC
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "6px", marginBottom: "10px", flexWrap: "wrap" }}>
                    {(["all", "main", "denizen", "degen"] as const).map((hub) => (
                      <button
                        key={hub}
                        type="button"
                        onClick={() => setHubFilter(hub)}
                        style={{
                          fontSize: "11px",
                          padding: "3px 9px",
                          cursor: "pointer",
                          fontWeight: hubFilter === hub ? 700 : 400,
                          backgroundColor: hubFilter === hub ? "#0d7a4f" : "#fff",
                          color: hubFilter === hub ? "#fff" : "#222",
                          border: "1px solid #ccc",
                          borderRadius: "3px",
                        }}
                      >
                        {hub === "all" ? `All (${data.pools.length})` : hub.charAt(0).toUpperCase() + hub.slice(1)}
                      </button>
                    ))}
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table
                      cellPadding={7}
                      cellSpacing={0}
                      style={{ width: "100%", background: "#fff", border: "1px solid #d5dede", fontSize: "11px", borderCollapse: "collapse" }}
                    >
                      <thead>
                        <tr style={{ textAlign: "left", background: "#eef3f3", borderBottom: "1px solid #ccc" }}>
                          <th>Board</th>
                          <th>Hub</th>
                          <th style={{ textAlign: "right" }}>Prize Pool (96.5%)</th>
                          <th style={{ textAlign: "right" }}>1% Daily</th>
                          <th style={{ textAlign: "right" }}>SOL / ETH</th>
                          <th style={{ textAlign: "right" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visiblePools.map((p) => (
                          <tr key={p.categoryKey} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>
                              <Link
                                to={p.pathPrefix}
                                style={{ fontWeight: 700, color: "#000", textDecoration: "none" }}
                              >
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "8px",
                                    height: "8px",
                                    borderRadius: "50%",
                                    backgroundColor: p.accent,
                                    marginRight: "6px",
                                  }}
                                />
                                {p.label}
                              </Link>
                              {p.solanaSplitterPda && (p.solanaVaultAta || p.solanaSplitterPda) ? (
                                <>
                                  {" "}
                                  <a
                                    href={`https://solscan.io/account/${encodeURIComponent(p.solanaVaultAta || p.solanaSplitterPda)}`}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    title={`On-chain Solana Reserve Vault for ${p.label}`}
                                    style={{
                                      fontSize: "9px",
                                      color: "#0d7a4f",
                                      fontWeight: 700,
                                      textDecoration: "underline",
                                    }}
                                  >
                                    🔒 Vault ↗
                                  </a>
                                </>
                              ) : null}
                            </td>
                            <td style={{ color: "#666", textTransform: "capitalize" }}>{p.hub}</td>
                            <td style={{ textAlign: "right", fontWeight: 700, color: "#0d7a4f" }}>
                              {fmtMicroUsdc(p.totalBalanceMicroUsdc)}
                            </td>
                            <td style={{ textAlign: "right" }}>{fmtMicroUsdc(p.dailyPayoutMicroUsdc)}</td>
                            <td style={{ textAlign: "right", color: "#666", fontSize: "10px" }}>
                              {fmtMicroUsdc(p.solanaBalanceMicroUsdc)} / {fmtMicroUsdc(p.ethBalanceMicroUsdc)}
                            </td>
                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <Link
                                to={`${p.pathPrefix}?donate=1`}
                                style={{
                                  backgroundColor: "#0d7a4f",
                                  color: "#fff",
                                  padding: "2px 8px",
                                  borderRadius: "3px",
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  textDecoration: "none",
                                }}
                              >
                                + Donate
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
