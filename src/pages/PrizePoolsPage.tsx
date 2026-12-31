import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { HnPageShell } from "../components/layout/HnPageShell";
import { ReputationSnapshotBanner } from "../components/reputation/ReputationSnapshotBanner";
import { apiFetch, isAbortError } from "../lib/apiClient";
import { trackCategoryLinkClick } from "../lib/analytics";
import { CATEGORY_INSTANCES } from "../lib/categoryInstances";
import {
  cpMoneyFetch,
  isUnifiedL1MoneyEnabled,
  topNewsBoardTopicKey,
  type L1RawPoolsListResponse,
} from "../lib/commentProtocol/l1Money";
import { isPrivateHeadlineBoard } from "../lib/gatedBoard";
import { safeBigInt } from "../lib/pohClient";
import { fmtMicroUsdc } from "../lib/usdcFormat";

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

export default function PrizePoolsPage() {
  const { authenticated, getAccessToken } = usePrivy();
  const [data, setData] = useState<PoolsListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [hubFilter, setHubFilter] = useState<"all" | "main" | "denizen" | "degen">("all");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        if (isUnifiedL1MoneyEnabled()) {
          const [l1Res, legacyRes] = await Promise.all([
            cpMoneyFetch("/api/pools?topicType=board&topicKeyPrefix=topnews:", {
              token,
              signal: controller.signal,
            }).catch(() => null),
            apiFetch("/pools", {
              token,
              signal: controller.signal,
            }).catch(() => null),
          ]);

          const l1Json = l1Res?.ok
            ? ((await l1Res.json().catch(() => null)) as L1RawPoolsListResponse | null)
            : null;
          const legacyJson = legacyRes?.ok
            ? ((await legacyRes.json().catch(() => null)) as PoolsListPayload | null)
            : null;

          if (l1Json && Array.isArray(l1Json.pools)) {
            const l1ByKey = new Map(l1Json.pools.map((p) => [p.topicKey.toLowerCase(), p]));
            const legacyByKey = new Map(
              (legacyJson?.pools ?? []).map((p) => [p.categoryKey.toLowerCase(), p]),
            );

            const allowGated = Boolean(
              legacyJson?.pools?.some((p) => p.categoryKey === "a-rich-mans-news"),
            );
            const rows: PoolRow[] = CATEGORY_INSTANCES.filter(
              (inst) => allowGated || inst.categoryKey !== "a-rich-mans-news",
            ).map((inst) => {
              // M-16: Never query or merge Comment Protocol L1 data for private `a-rich-mans-news`.
              const l1 = isPrivateHeadlineBoard(inst.categoryKey)
                ? undefined
                : l1ByKey.get(topNewsBoardTopicKey(inst.categoryKey));
              const leg = legacyByKey.get(inst.categoryKey.toLowerCase());
              const l1Sol = safeBigInt(l1?.solanaBalanceMicroUsdc);
              const l1Eth = safeBigInt(l1?.ethBalanceMicroUsdc);
              const legSol = safeBigInt(leg?.solanaBalanceMicroUsdc);
              const legEth = safeBigInt(leg?.ethBalanceMicroUsdc);
              const solBal = l1Sol + legSol;
              const ethBal = l1Eth + legEth;
              const totalBal = solBal + ethBal;
              const bps = l1?.dailyDistributionBps ?? leg?.dailyDistributionBps ?? 100;
              const daily = (totalBal * safeBigInt(bps, 100n)) / 10_000n;
              const totalDonated =
                safeBigInt(l1?.totalDonatedMicroUsdc) + safeBigInt(leg?.totalDonatedMicroUsdc);
              const totalDist =
                safeBigInt(l1?.totalDistributedMicroUsdc) +
                safeBigInt(leg?.totalDistributedMicroUsdc);

              return {
                id: l1?.id ?? leg?.id ?? `virtual:${inst.categoryKey}`,
                categoryKey: inst.categoryKey,
                label: inst.title,
                pathPrefix: inst.pathPrefix,
                accent: inst.accent,
                hub: inst.hub,
                dailyDistributionBps: bps,
                topN: l1?.topN ?? leg?.topN ?? 30,
                solanaBalanceMicroUsdc: solBal.toString(),
                ethBalanceMicroUsdc: ethBal.toString(),
                totalBalanceMicroUsdc: totalBal.toString(),
                dailyPayoutMicroUsdc: daily.toString(),
                totalDonatedMicroUsdc: totalDonated.toString(),
                totalDistributedMicroUsdc: totalDist.toString(),
                solanaSplitterPda: l1?.solanaSplitterPda ?? leg?.solanaSplitterPda ?? null,
                solanaVaultAta: l1?.solanaVaultAta ?? leg?.solanaVaultAta ?? null,
              };
            });

            rows.sort((a, b) => {
              const diff = safeBigInt(b.totalBalanceMicroUsdc) - safeBigInt(a.totalBalanceMicroUsdc);
              if (diff !== 0n) return diff > 0n ? 1 : -1;
              return 0;
            });

            const totalBalance = rows.reduce((s, r) => s + safeBigInt(r.totalBalanceMicroUsdc), 0n);
            const totalDaily = rows.reduce((s, r) => s + safeBigInt(r.dailyPayoutMicroUsdc), 0n);
            const totalDistributed = rows.reduce(
              (s, r) => s + safeBigInt(r.totalDistributedMicroUsdc),
              0n,
            );

            if (!controller.signal.aborted) {
              setData({
                boardCount: rows.length,
                totalBoardsInNetwork: CATEGORY_INSTANCES.length,
                totalBalanceMicroUsdc: totalBalance.toString(),
                totalDailyPayoutMicroUsdc: totalDaily.toString(),
                totalDistributedMicroUsdc: totalDistributed.toString(),
                poolShareBps: l1Json.summary?.poolShareBps ?? 9650,
                protocolFeeBps: l1Json.summary?.protocolFeeBps ?? 350,
                pools: rows,
              });
            }
            return;
          }

          if (legacyJson && !controller.signal.aborted) {
            setData(legacyJson);
          }
          return;
        }

        const res = await apiFetch("/pools", {
          token,
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as PoolsListPayload | null;
        if (json && !controller.signal.aborted) setData(json);
      } catch (err) {
        if (isAbortError(err)) return;
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  const totalBoards =
    data?.pools?.length ??
    data?.boardCount ??
    CATEGORY_INSTANCES.filter((c) => c.categoryKey !== "a-rich-mans-news").length;
  const visiblePools = (data?.pools ?? []).filter(
    (p) => hubFilter === "all" || p.hub === hubFilter,
  );

  return (
    <HnPageShell
      accentColor="#0d7a4f"
      footerMode="compact"
      pageHeading={`TopNews Prize Pools (${totalBoards} Boards)`}
      navLeft={
        <>
          <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
            TopNews Prize Pools ({totalBoards} Boards)
          </b>
          {" | "}
          <Link to="/top" style={{ color: "white" }}>Top Today</Link>
          {" | "}
          <Link to="/leaders" style={{ color: "white" }}>Leaders</Link>
        </>
      }
      contentStyle={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}
    >
      <h2 className="tn-sr-only">How Prize Pools Work</h2>
      <div style={{ marginBottom: "12px", color: "#444", lineHeight: 1.5 }}>
        Every one of TopNews&apos;s {totalBoards} discussion boards has its own dual-chain USDC Prize Pool (Solana &amp; Ethereum).{" "}
        <strong>96.5%</strong> of every contribution funds the board&apos;s prize pool reserve and{" "}
        <strong>3.5%</strong> supports TopNews. Each pool distributes <strong>1% per day</strong> equally across the{" "}
        <strong>Top 30 contributors</strong> of the day (headline posts, upvotes, comments &amp; replies — paid at 3:00 AM EST / Midnight PST).{" "}
        After 100 comments, Proof of Humanity (Humanity Protocol hand scan or Gitcoin Passport) is required to stay eligible for Prize Pool payouts.
        <div style={{ marginTop: "6px", fontSize: "11px", color: "#666" }}>
          No purchase necessary on standard boards. Pool contributions are final, non-refundable, and{" "}
          <strong>not</strong> tax-deductible charitable donations (Unstoppable Code LLC is a for-profit Wyoming LLC).{" "}
          <Link to="/terms#prize-pools" style={{ color: "#0d7a4f", fontWeight: 700 }}>
            Official Prize Pool Rules &amp; Terms →
          </Link>
        </div>
      </div>

      <ReputationSnapshotBanner />

      {loading ? (
        <div style={{ color: "#828282" }}>Loading prize pools...</div>
      ) : !data ? (
        <div style={{ color: "#c00" }}>Could not load prize pools.</div>
      ) : (
        <>
          <h2 className="tn-sr-only">Active Prize Pool Totals</h2>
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
                        onClick={() => trackCategoryLinkClick(p.categoryKey, "prize_pools")}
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
                        onClick={() => trackCategoryLinkClick(p.categoryKey, "prize_pools")}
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
    </HnPageShell>
  );
}
