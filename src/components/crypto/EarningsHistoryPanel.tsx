import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import { apiFetch, isAbortError } from "../../lib/apiClient";
import { CATEGORY_INSTANCES } from "../../lib/categoryInstances";
import {
  cpMoneyFetch,
  isUnifiedL1MoneyEnabled,
  type L1RawWalletsMeResponse,
} from "../../lib/commentProtocol/l1Money";
import { safeBigInt } from "../../lib/pohClient";
import { fmtUsdc } from "../../lib/usdcFormat";
import { txExplorerHref } from "../../lib/usdcTransfers";

function safeInternalPath(raw?: string | null, fallback = "/pools"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  return /^\/(?![/\\])/.test(trimmed) ? trimmed : fallback;
}

function safeSolscanTxHref(
  solscanUrl?: string | null,
  solanaTxSig?: string | null,
  ethTxHash?: string | null,
): { href: string; label: string } | null {
  if (typeof solscanUrl === "string" && solscanUrl.trim()) {
    try {
      const parsed = new URL(solscanUrl.trim());
      if (
        parsed.protocol === "https:" &&
        parsed.hostname === "solscan.io" &&
        !parsed.username &&
        !parsed.password
      ) {
        return { href: parsed.toString(), label: "Solscan ↗" };
      }
    } catch {
      /* ignore invalid solscanUrl and fall back to derived txExplorerHref */
    }
  }
  const derivedSol = txExplorerHref("solana", solanaTxSig);
  if (derivedSol) {
    return { href: derivedSol, label: "Solscan ↗" };
  }
  const derivedEth = txExplorerHref("ethereum", ethTxHash);
  if (derivedEth) {
    return { href: derivedEth, label: "Etherscan ↗" };
  }
  return null;
}

interface StreakSummary {
  currentStreak: number;
  longestStreak: number;
  activeToday: boolean;
  activeDaysTotal: number;
}

interface PayoutHistoryRow {
  id: string;
  epochDate: string;
  categoryKey: string;
  boardLabel: string;
  pathPrefix: string;
  rank: number;
  scoreWeight: number;
  amountMicroUsdc: string;
  amountUsdc: number;
  status: string;
  distributionStatus?: string;
  isPendingSync?: boolean;
  solanaTxSig: string | null;
  ethTxHash: string | null;
  solscanUrl: string | null;
  createdAt: string;
}

interface PayoutHistoryResponse {
  streak: StreakSummary;
  totalEarnedMicroUsdc: string;
  totalCollectedMicroUsdc: string;
  totalAccruedMicroUsdc: string;
  history: PayoutHistoryRow[];
}

interface L1PoolSummaryRow {
  poolId: string;
  label: string;
  pathPrefix: string;
  accruedMicroUsdc: string;
  claimedMicroUsdc: string;
}

export const EarningsHistoryPanel: React.FC<{
  onStreakLoaded?: (streakDays: number) => void;
}> = ({ onStreakLoaded }) => {
  const { authenticated, getAccessToken } = usePrivy();
  const [data, setData] = useState<PayoutHistoryResponse | null>(null);
  const [l1Pools, setL1Pools] = useState<L1PoolSummaryRow[]>([]);
  const [l1TotalEarnedMicro, setL1TotalEarnedMicro] = useState<bigint>(0n);
  const [loading, setLoading] = useState(true);
  const onStreakLoadedRef = useRef(onStreakLoaded);
  onStreakLoadedRef.current = onStreakLoaded;

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    if (!authenticated) {
      if (!signal?.aborted) setLoading(false);
      return;
    }
    try {
      const token = await getAccessToken();
      if (!token || signal?.aborted) return;
      const [legacyRes, l1Res] = await Promise.all([
        apiFetch("/pools/me/history", { token, cache: "no-store", signal }).catch(() => null),
        isUnifiedL1MoneyEnabled()
          ? cpMoneyFetch("/api/wallets/me", { token, cache: "no-store", signal }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (signal?.aborted) return;

      if (legacyRes?.ok) {
        const json = (await legacyRes.json()) as PayoutHistoryResponse;
        if (!signal?.aborted) {
          setData(json);
          if (onStreakLoadedRef.current) {
            onStreakLoadedRef.current(Number(json?.streak?.currentStreak ?? 0));
          }
        }
      }

      if (l1Res?.ok) {
        const l1Json = (await l1Res.json()) as L1RawWalletsMeResponse;
        if (!signal?.aborted) {
          const accrued = safeBigInt(l1Json.prizePools?.accruedMicroUsdc);
          const claimed = safeBigInt(l1Json.prizePools?.claimedMicroUsdc);
          setL1TotalEarnedMicro(accrued + claimed);
          const mapped: L1PoolSummaryRow[] = (l1Json.prizePools?.pools ?? []).map((p) => {
            const cleanKey = p.topicKey.replace(/^topnews:/i, "").toLowerCase();
            const inst = CATEGORY_INSTANCES.find(
              (c) => c.categoryKey.toLowerCase() === cleanKey,
            );
            return {
              poolId: p.poolId,
              label: inst?.title || p.label || p.topicKey,
              pathPrefix: safeInternalPath(inst?.pathPrefix, "/pools"),
              accruedMicroUsdc: p.accruedMicroUsdc || "0",
              claimedMicroUsdc: p.claimedMicroUsdc || "0",
            };
          });
          setL1Pools(mapped);
        }
      }
    } catch (err) {
      if (isAbortError(err)) return;
      /* non-blocking */
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [authenticated, getAccessToken]);

  useEffect(() => {
    let activeController = new AbortController();
    void loadHistory(activeController.signal);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        activeController.abort();
        activeController = new AbortController();
        void loadHistory(activeController.signal);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      activeController.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadHistory]);

  if (!authenticated) return null;

  const streak = data?.streak;
  const rows = data?.history ?? [];
  const combinedTotalEarnedMicro =
    safeBigInt(data?.totalEarnedMicroUsdc) + l1TotalEarnedMicro;

  return (
    <div
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #d5e0e0",
        borderRadius: "6px",
        padding: "14px",
        marginTop: "14px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
          marginBottom: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <strong style={{ fontSize: "13px", color: "#111" }}>Daily Prize Pool Earnings History</strong>
          {streak ? (
            <span
              style={{
                fontSize: "11px",
                padding: "2px 8px",
                borderRadius: "999px",
                backgroundColor: streak.currentStreak > 0 ? "#fff3e6" : "#f0f4f4",
                border: `1px solid ${streak.currentStreak > 0 ? "#f5c28b" : "#d5e0e0"}`,
                color: streak.currentStreak > 0 ? "#b84300" : "#555",
                fontWeight: 700,
              }}
            >
              {streak.currentStreak > 0
                ? `🔥 ${streak.currentStreak}d streak`
                : "0d streak"}
              {streak.longestStreak > streak.currentStreak
                ? ` · Best ${streak.longestStreak}d`
                : ""}
            </span>
          ) : null}
        </div>
        {combinedTotalEarnedMicro > 0n ? (
          <span style={{ fontSize: "11px", color: "#0d7a4f", fontWeight: 700 }}>
            Total Earned: {fmtUsdc(combinedTotalEarnedMicro.toString())} USDC
          </span>
        ) : null}
      </div>

      {l1Pools.length > 0 ? (
        <div
          style={{
            marginBottom: rows.length > 0 ? "12px" : 0,
            padding: "8px 10px",
            backgroundColor: "#f3faf6",
            border: "1px solid #cce8d8",
            borderRadius: "4px",
          }}
        >
          <div style={{ fontSize: "11px", fontWeight: 700, color: "#0d7a4f", marginBottom: "6px" }}>
            Active Pool Earnings
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "11px" }}>
            {l1Pools.map((p) => {
              const accrued = safeBigInt(p.accruedMicroUsdc);
              const claimed = safeBigInt(p.claimedMicroUsdc);
              return (
                <div
                  key={p.poolId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <Link
                    to={safeInternalPath(p.pathPrefix)}
                    style={{ color: "#053eff", fontWeight: 700, textDecoration: "none" }}
                  >
                    {p.label}
                  </Link>
                  <span style={{ color: "#0d7a4f", fontWeight: 700 }}>
                    {accrued > 0n
                      ? `${fmtUsdc(p.accruedMicroUsdc)} ready to claim`
                      : null}
                    {accrued > 0n && claimed > 0n
                      ? " · "
                      : null}
                    {claimed > 0n
                      ? `${fmtUsdc(p.claimedMicroUsdc)} claimed`
                      : null}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {loading && !data && l1Pools.length === 0 ? (
        <div style={{ fontSize: "11px", color: "#828282" }}>Loading payout history...</div>
      ) : rows.length === 0 && l1Pools.length === 0 ? (
        <div style={{ fontSize: "11px", color: "#828282" }}>
          No daily prize pool payouts yet. Post headlines or comment on any funded board to rank in the daily Top 30 splitter.
        </div>
      ) : rows.length > 0 ? (
        <div style={{ overflowX: "auto" }}>
          <table
            cellPadding={0}
            cellSpacing={0}
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "11px",
              minWidth: "460px",
            }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid #dfe7e7", color: "#666", textAlign: "left" }}>
                <th style={{ padding: "6px 8px 6px 0", fontWeight: 700 }}>Day</th>
                <th style={{ padding: "6px 8px", fontWeight: 700 }}>Board</th>
                <th style={{ padding: "6px 8px", fontWeight: 700 }}>Rank</th>
                <th style={{ padding: "6px 8px", fontWeight: 700 }}>Payout</th>
                <th style={{ padding: "6px 8px", fontWeight: 700 }}>Status</th>
                <th style={{ padding: "6px 0 6px 8px", fontWeight: 700, textAlign: "right" }}>On-Chain Tx</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const safeTx = safeSolscanTxHref(r.solscanUrl, r.solanaTxSig, r.ethTxHash);
                const safeBoardPath = safeInternalPath(r.pathPrefix);
                const isCollected = r.status === "collected";
                const isPendingSync = Boolean(
                  !isCollected &&
                    (r.isPendingSync ||
                      r.distributionStatus === "pending_sync" ||
                      r.distributionStatus === "sync_failed" ||
                      r.distributionStatus === "retrying"),
                );
                return (
                  <tr key={r.id} style={{ borderBottom: "1px solid #f0f4f4" }}>
                    <td style={{ padding: "7px 8px 7px 0", color: "#333", whiteSpace: "nowrap" }}>
                      {r.epochDate}
                    </td>
                    <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>
                      <Link
                        to={safeBoardPath}
                        style={{ color: "#053eff", fontWeight: 700, textDecoration: "none" }}
                      >
                        {r.boardLabel}
                      </Link>
                    </td>
                    <td style={{ padding: "7px 8px", fontWeight: 700, color: "#111" }}>
                      #{r.rank}
                    </td>
                    <td style={{ padding: "7px 8px", fontWeight: 700, color: "#0d7a4f", whiteSpace: "nowrap" }}>
                      +{fmtUsdc(r.amountMicroUsdc)} USDC
                    </td>
                    <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>
                      <span
                        style={{
                          fontSize: "10px",
                          padding: "2px 6px",
                          borderRadius: "3px",
                          fontWeight: 700,
                          backgroundColor: isCollected
                            ? "#eaf7f0"
                            : isPendingSync
                              ? "#eef4ff"
                              : "#fff7e6",
                          color: isCollected
                            ? "#0d7a4f"
                            : isPendingSync
                              ? "#2554a3"
                              : "#a85d00",
                          border: `1px solid ${
                            isCollected
                              ? "#bfe6d0"
                              : isPendingSync
                                ? "#c4d8fb"
                                : "#f0d399"
                          }`,
                        }}
                      >
                        {isCollected
                          ? "Collected"
                          : isPendingSync
                            ? "Pending on-chain sync"
                            : "Ready to collect"}
                      </span>
                    </td>
                    <td style={{ padding: "7px 0 7px 8px", textAlign: "right", whiteSpace: "nowrap" }}>
                      {safeTx ? (
                        <a
                          href={safeTx.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: "#053eff", textDecoration: "underline", fontSize: "10px" }}
                        >
                          {safeTx.label}
                        </a>
                      ) : isPendingSync ? (
                        <span style={{ color: "#2554a3", fontSize: "10px" }}>Queued</span>
                      ) : (
                        <span style={{ color: "#999" }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
};
