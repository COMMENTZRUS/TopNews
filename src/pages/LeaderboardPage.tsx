import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";
import { trackCategoryLinkClick } from "../lib/analytics";
import { CATEGORY_INSTANCES } from "../lib/categoryInstances";
import {
  cpMoneyFetch,
  isUnifiedL1MoneyEnabled,
  mergeGlobalLeaderboards,
  topNewsBoardTopicKey,
  type GlobalLeaderboardPayload,
  type L1RawPoolsListResponse,
} from "../lib/commentProtocol/l1Money";
import { isPrivateHeadlineBoard } from "../lib/gatedBoard";
import { safeBigInt } from "../lib/pohClient";
import { fmtMicroUsdc } from "../lib/usdcFormat";
import { Og69Badge } from "../components/Og69Badge";
import { ReputationSnapshotBanner } from "../components/reputation/ReputationSnapshotBanner";

interface BoardLeaderEntry {
  rank: number;
  username: string;
  og69Verified: boolean;
  reputationUsdc: number;
  score: number;
  postCount: number;
  commentCount: number;
  projectedDailyMicroUsdc: string;
}

interface BoardLeaderboardRow {
  categoryKey: string;
  label: string;
  pathPrefix: string;
  accent: string;
  hub: "main" | "denizen" | "degen";
  poolBalanceMicroUsdc: string;
  dailyPayoutMicroUsdc: string;
  dailyDistributionBps?: number;
  topN: number;
  contributorCount: number;
  top3: BoardLeaderEntry[];
  leaders: BoardLeaderEntry[];
}

interface AllBoardLeaderboardsPayload {
  window: "all" | "today";
  epochDate: string;
  boardCount: number;
  totalBoardsInNetwork: number;
  boards: BoardLeaderboardRow[];
}

type LeaderTab = "boards" | "reputation" | "karma" | "tips";
type HubFilter = "all" | "main" | "denizen" | "degen";

export default function LeaderboardPage() {
  const { authenticated, getAccessToken } = usePrivy();
  const [searchParams, setSearchParams] = useSearchParams();

  const boardParam = (searchParams.get("board") || "").trim();
  const windowParam: "all" | "today" = searchParams.get("window") === "today" ? "today" : "all";
  const tabParam = searchParams.get("tab");

  const [tab, setTab] = useState<LeaderTab>(() => {
    if (boardParam) return "boards";
    if (tabParam === "reputation" || tabParam === "karma" || tabParam === "tips") return tabParam;
    return "boards";
  });
  const [hubFilter, setHubFilter] = useState<HubFilter>("all");
  const [selectedBoardKey, setSelectedBoardKey] = useState<string>(boardParam || "all");
  const [boardWindow, setBoardWindow] = useState<"all" | "today">(windowParam);

  const [globalData, setGlobalData] = useState<GlobalLeaderboardPayload | null>(null);
  const [globalLoading, setGlobalLoading] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [boardsData, setBoardsData] = useState<AllBoardLeaderboardsPayload | null>(null);
  const [boardsLoading, setBoardsLoading] = useState(true);
  const [boardsError, setBoardsError] = useState<string | null>(null);

  // Sync URL query params into local state on navigation and browser Back/Forward
  useEffect(() => {
    const nextTab: LeaderTab = boardParam
      ? "boards"
      : tabParam === "reputation" || tabParam === "karma" || tabParam === "tips"
        ? tabParam
        : "boards";
    setTab(nextTab);
    setSelectedBoardKey(boardParam || "all");
    setBoardWindow(windowParam);
  }, [boardParam, tabParam, windowParam]);

  useEffect(() => {
    const controller = new AbortController();
    setGlobalError(null);
    void (async () => {
      try {
        const fetchL1Global = async (): Promise<unknown | null> => {
          if (!isUnifiedL1MoneyEnabled()) return null;
          const poolLbRes = await cpMoneyFetch("/api/pools/leaderboard", {
            signal: controller.signal,
          }).catch(() => null);
          if (poolLbRes?.ok) {
            return poolLbRes.json().catch(() => null);
          }
          if (controller.signal.aborted) return null;
          const walletLbRes = await cpMoneyFetch("/api/wallets/leaderboard", {
            signal: controller.signal,
          }).catch(() => null);
          if (walletLbRes?.ok) {
            return walletLbRes.json().catch(() => null);
          }
          return null;
        };

        const [res, l1Raw] = await Promise.all([
          apiFetch("/wallets/leaderboard", {
            signal: controller.signal,
          }).catch(() => null),
          fetchL1Global(),
        ]);
        if (controller.signal.aborted) return;

        const legacyJson = res?.ok
          ? ((await res.json().catch(() => null)) as GlobalLeaderboardPayload | null)
          : null;
        if (controller.signal.aborted) return;

        if (!legacyJson && !l1Raw) {
          setGlobalError(
            res
              ? await extractApiError(res, `Failed to load leaderboard (${res.status})`)
              : "Network error loading leaderboard.",
          );
          return;
        }

        setGlobalData(mergeGlobalLeaderboards(legacyJson, l1Raw));
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setGlobalError("Network error loading leaderboard.");
        }
      } finally {
        if (!controller.signal.aborted) setGlobalLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setBoardsLoading(true);
    setBoardsError(null);
    void (async () => {
      try {
        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        const [res, l1PoolsRes] = await Promise.all([
          apiFetch(`/pools/leaderboards?window=${encodeURIComponent(boardWindow)}`, {
            token,
            signal: controller.signal,
          }),
          isUnifiedL1MoneyEnabled()
            ? cpMoneyFetch("/api/pools?topicType=board&topicKeyPrefix=topnews:", {
                signal: controller.signal,
              }).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setBoardsError(
              await extractApiError(res, `Failed to load board leaderboards (${res.status})`),
            );
          }
          return;
        }
        const json = (await res.json()) as AllBoardLeaderboardsPayload;
        const l1PoolsJson = l1PoolsRes?.ok
          ? ((await l1PoolsRes.json().catch(() => null)) as L1RawPoolsListResponse | null)
          : null;
        if (l1PoolsJson?.pools?.length) {
          const l1ByTopic = new Map(
            l1PoolsJson.pools.map((p) => [p.topicKey.toLowerCase(), p]),
          );
          json.boards = json.boards.map((b) => {
            // M-16: Strictly isolate private `a-rich-mans-news` board from Comment Protocol L1.
            if (isPrivateHeadlineBoard(b.categoryKey)) return b;
            const l1 = l1ByTopic.get(topNewsBoardTopicKey(b.categoryKey));
            if (!l1) return b;
            const totalBal =
              safeBigInt(b.poolBalanceMicroUsdc) + safeBigInt(l1.totalBalanceMicroUsdc);
            const bps = l1.dailyDistributionBps ?? b.dailyDistributionBps ?? 100;
            const dailyPay = (totalBal * safeBigInt(bps, 100n)) / 10_000n;
            const topN = Math.max(1, Number(b.topN) || 30);
            const slots = BigInt(topN);
            const perSlot = dailyPay > 0n ? dailyPay / slots : 0n;
            const eligibleCount = Math.min(b.leaders.length, topN);
            const dust =
              eligibleCount === topN && perSlot > 0n ? dailyPay - perSlot * slots : 0n;
            const updatedLeaders = b.leaders.map((entry, idx) => ({
              ...entry,
              projectedDailyMicroUsdc:
                idx < topN && perSlot > 0n
                  ? (idx === 0 ? perSlot + dust : perSlot).toString()
                  : "0",
            }));
            return {
              ...b,
              poolBalanceMicroUsdc: totalBal.toString(),
              dailyPayoutMicroUsdc: dailyPay.toString(),
              top3: updatedLeaders.slice(0, 3),
              leaders: updatedLeaders,
            };
          });
        }
        if (!controller.signal.aborted) setBoardsData(json);
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setBoardsError("Network error loading board leaderboards.");
        }
      } finally {
        if (!controller.signal.aborted) setBoardsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken, boardWindow]);

  const allBoards = useMemo(() => boardsData?.boards ?? [], [boardsData]);

  const filteredBoards = useMemo(
    () => allBoards.filter((b) => hubFilter === "all" || b.hub === hubFilter),
    [allBoards, hubFilter],
  );

  const selectedBoard = useMemo(() => {
    if (selectedBoardKey === "all") return null;
    return allBoards.find((b) => b.categoryKey === selectedBoardKey) ?? null;
  }, [allBoards, selectedBoardKey]);

  const selectTab = (nextTab: LeaderTab) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === "boards") {
      next.delete("tab");
    } else {
      next.set("tab", nextTab);
      next.delete("board");
    }
    setSearchParams(next);
  };

  const selectBoard = (key: string) => {
    setSelectedBoardKey(key);
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    if (key === "all") next.delete("board");
    else next.set("board", key);
    if (boardWindow === "today") next.set("window", "today");
    else next.delete("window");
    setSearchParams(next);
  };

  const selectWindow = (nextWin: "all" | "today") => {
    setBoardWindow(nextWin);
    const next = new URLSearchParams(searchParams);
    if (nextWin === "today") next.set("window", "today");
    else next.delete("window");
    setSearchParams(next);
  };

  const publicDefaultBoardCount = CATEGORY_INSTANCES.filter(
    (c) => c.categoryKey !== "a-rich-mans-news",
  ).length;
  const visibleBoardCount =
    boardsData?.boards?.length ?? boardsData?.boardCount ?? publicDefaultBoardCount;
  const totalBoardCount = visibleBoardCount;

  const globalRows =
    tab === "reputation"
      ? globalData?.byReputation ?? []
      : tab === "karma"
        ? globalData?.byKarma ?? []
        : globalData?.byTipsEarned ?? [];

  return (
    <HnPageShell
      accentColor="#053eff"
      pageHeading={`TopNews Leaders (${totalBoardCount} Boards)`}
      navLeft={
        <>
          <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
            <Link style={{ color: "white" }} to="/leaders" onClick={() => setHubFilter("all")}>
              Leaders
            </Link>
          </b>{" "}
          <Link style={{ color: "white" }} to="/pools">
            prize pools
          </Link>
          {" | "}
          <Link style={{ color: "white" }} to="/top">
            top
          </Link>
          {" | "}
          <Link style={{ color: "white" }} to="/search">
            search
          </Link>
        </>
      }
      contentStyle={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}
    >
              <ReputationSnapshotBanner />

              {/* Primary Leaderboard Tabs */}
              <div style={{ display: "flex", gap: "10px", marginBottom: "14px", flexWrap: "wrap", alignItems: "center" }}>
                {(
                  [
                    ["boards", `${totalBoardCount} Board Leaderboards`],
                    ["reputation", "Top Reputation ($USDC)"],
                    ["karma", "Top Karma"],
                    ["tips", "Most Tipped ($USDC)"],
                  ] as const
                ).map(([key, label], idx) => (
                  <span key={key} style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
                    {idx > 0 ? <span style={{ color: "#bbb" }}>|</span> : null}
                    <button
                      type="button"
                      onClick={() => selectTab(key)}
                      style={{
                        fontWeight: tab === key ? 700 : 400,
                        textDecoration: tab === key ? "underline" : "none",
                        color: tab === key ? "#053eff" : "#222",
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontSize: "12px",
                        padding: 0,
                        fontFamily: "Verdana, Geneva, sans-serif",
                      }}
                    >
                      {label}
                    </button>
                  </span>
                ))}
              </div>

              {tab === "boards" ? (
                <div>
                  {/* Hub filter + Timeframe toggle */}
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      marginBottom: "10px",
                      paddingBottom: "8px",
                      borderBottom: "1px solid #e0e8e8",
                    }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                      {(
                        [
                          ["all", `All Boards (${visibleBoardCount})`],
                          ["main", "Main"],
                          ["denizen", "Denizen"],
                          ["degen", "Degen"],
                        ] as const
                      ).map(([hub, label]) => (
                        <button
                          key={hub}
                          type="button"
                          onClick={() => {
                            setHubFilter(hub);
                            if (
                              selectedBoardKey !== "all" &&
                              hub !== "all" &&
                              selectedBoard?.hub !== hub
                            ) {
                              selectBoard("all");
                            }
                          }}
                          style={{
                            fontSize: "11px",
                            padding: "4px 9px",
                            cursor: "pointer",
                            borderRadius: "3px",
                            border: "1px solid #cfd8d8",
                            backgroundColor: hubFilter === hub ? "#053eff" : "#fff",
                            color: hubFilter === hub ? "#fff" : "#222",
                            fontWeight: hubFilter === hub ? 700 : 400,
                            fontFamily: "Verdana, Geneva, sans-serif",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={() => selectWindow("all")}
                        style={{
                          fontSize: "11px",
                          padding: "4px 9px",
                          cursor: "pointer",
                          borderRadius: "3px",
                          border: "1px solid #cfd8d8",
                          backgroundColor: boardWindow === "all" ? "#111" : "#fff",
                          color: boardWindow === "all" ? "#fff" : "#222",
                          fontWeight: boardWindow === "all" ? 700 : 400,
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        All-Time
                      </button>
                      <button
                        type="button"
                        onClick={() => selectWindow("today")}
                        style={{
                          fontSize: "11px",
                          padding: "4px 9px",
                          cursor: "pointer",
                          borderRadius: "3px",
                          border: "1px solid #cfd8d8",
                          backgroundColor: boardWindow === "today" ? "#0d7a4f" : "#fff",
                          color: boardWindow === "today" ? "#fff" : "#222",
                          fontWeight: boardWindow === "today" ? 700 : 400,
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        Today (Top 30 Pool)
                      </button>
                    </div>
                  </div>

                  {/* Interactive 27-Board Quick Selector Pills */}
                  {!boardsLoading && filteredBoards.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "5px",
                        marginBottom: "14px",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => selectBoard("all")}
                        style={{
                          fontSize: "10px",
                          padding: "3px 8px",
                          borderRadius: "3px",
                          cursor: "pointer",
                          border: selectedBoardKey === "all" ? "1px solid #111" : "1px solid #d5dede",
                          backgroundColor: selectedBoardKey === "all" ? "#111" : "#fff",
                          color: selectedBoardKey === "all" ? "#fff" : "#333",
                          fontWeight: selectedBoardKey === "all" ? 700 : 400,
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        Overview (All)
                      </button>
                      {filteredBoards.map((b) => {
                        const isSelected = selectedBoardKey === b.categoryKey;
                        return (
                          <button
                            key={b.categoryKey}
                            type="button"
                            onClick={() => selectBoard(b.categoryKey)}
                            style={{
                              fontSize: "10px",
                              padding: "3px 8px",
                              borderRadius: "3px",
                              cursor: "pointer",
                              border: isSelected ? `1px solid ${b.accent}` : "1px solid #d5dede",
                              backgroundColor: isSelected ? b.accent : "#fff",
                              color: isSelected
                                ? b.accent === "#d1d10a"
                                  ? "#111"
                                  : "#fff"
                                : "#222",
                              fontWeight: isSelected ? 700 : 400,
                              fontFamily: "Verdana, Geneva, sans-serif",
                            }}
                          >
                            {b.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {boardsLoading ? (
                    <div style={{ color: "#828282", padding: "8px 0" }}>
                      Loading {totalBoardCount} board leaderboards...
                    </div>
                  ) : boardsError ? (
                    <div style={{ color: "#c00", padding: "8px 0" }}>{boardsError}</div>
                  ) : selectedBoard ? (
                    /* Single Board Top-30 View */
                    <div>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "10px",
                          padding: "10px 12px",
                          backgroundColor: "#fff",
                          border: "1px solid #d5dede",
                          borderLeft: `4px solid ${selectedBoard.accent}`,
                          borderRadius: "4px",
                          marginBottom: "12px",
                        }}
                      >
                        <div>
                          <div style={{ fontSize: "14px", fontWeight: 700, color: "#111" }}>
                            {selectedBoard.label} Leaderboard{" "}
                            <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>
                              ({boardWindow === "today" ? `Today · ${boardsData?.epochDate}` : "All-Time"})
                            </span>
                          </div>
                          <div style={{ fontSize: "11px", color: "#555", marginTop: "3px" }}>
                            Prize Pool:{" "}
                            <strong style={{ color: "#0d7a4f" }}>
                              {fmtMicroUsdc(selectedBoard.poolBalanceMicroUsdc)} USDC
                            </strong>{" "}
                            · 1%/day ({fmtMicroUsdc(selectedBoard.dailyPayoutMicroUsdc)}/day) → Top{" "}
                            {selectedBoard.topN} · {selectedBoard.contributorCount} ranked
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "11px" }}>
                          <Link
                            to={selectedBoard.pathPrefix}
                            onClick={() => trackCategoryLinkClick(selectedBoard.categoryKey, "leaderboard")}
                            style={{ color: "#053eff", textDecoration: "underline", fontWeight: 600 }}
                          >
                            Visit {selectedBoard.label} →
                          </Link>
                          <Link
                            to={`${selectedBoard.pathPrefix}?donate=1`}
                            onClick={() => trackCategoryLinkClick(selectedBoard.categoryKey, "leaderboard")}
                            style={{
                              padding: "4px 9px",
                              backgroundColor: "#0d7a4f",
                              color: "#fff",
                              borderRadius: "3px",
                              textDecoration: "none",
                              fontWeight: 700,
                            }}
                          >
                            + Donate
                          </Link>
                          <button
                            type="button"
                            onClick={() => selectBoard("all")}
                            style={{
                              fontSize: "11px",
                              padding: "3px 8px",
                              cursor: "pointer",
                              backgroundColor: "#f5f5f5",
                              border: "1px solid #ccc",
                              borderRadius: "3px",
                            }}
                          >
                            ← All Boards
                          </button>
                        </div>
                      </div>

                      {selectedBoard.leaders.length === 0 ? (
                        <div style={{ color: "#777", padding: "12px 0" }}>
                          No ranked contributors on <strong>{selectedBoard.label}</strong>{" "}
                          {boardWindow === "today" ? "today yet" : "yet"}.{" "}
                          <Link
                            to={selectedBoard.pathPrefix}
                            onClick={() => trackCategoryLinkClick(selectedBoard.categoryKey, "leaderboard")}
                            style={{ color: "#053eff", textDecoration: "underline" }}
                          >
                            Be the first to post or comment →
                          </Link>
                        </div>
                      ) : (
                        <div style={{ overflowX: "auto" }}>
                          <table
                            cellPadding={6}
                            cellSpacing={0}
                            style={{
                              width: "100%",
                              backgroundColor: "#fff",
                              border: "1px solid #e0e8e8",
                              borderCollapse: "collapse",
                              fontSize: "11px",
                            }}
                          >
                            <thead>
                              <tr style={{ textAlign: "left", color: "#666", borderBottom: "1px solid #d5dede", backgroundColor: "#f8fbfb" }}>
                                <th>#</th>
                                <th>User</th>
                                <th style={{ textAlign: "right" }}>Board Score</th>
                                <th style={{ textAlign: "right" }}>Comments</th>
                                <th style={{ textAlign: "right" }}>Posts</th>
                                <th style={{ textAlign: "right" }}>Reputation</th>
                                <th style={{ textAlign: "right" }}>Est. Daily Pool</th>
                              </tr>
                            </thead>
                            <tbody>
                              {selectedBoard.leaders.map((u) => (
                                <tr key={u.username} style={{ borderTop: "1px solid #eef3f3" }}>
                                  <td style={{ color: "#666", fontWeight: u.rank <= 3 ? 700 : 400 }}>
                                    {u.rank}.
                                  </td>
                                  <td>
                                    <Link
                                      to={`/user/${encodeURIComponent(u.username)}`}
                                      style={{
                                        color: "#000",
                                        textDecoration: "none",
                                        fontWeight: u.rank <= 3 ? 700 : 500,
                                      }}
                                    >
                                      {u.username}
                                    </Link>
                                    <Og69Badge verified={u.og69Verified} />
                                  </td>
                                  <td style={{ textAlign: "right", fontWeight: 700 }}>{u.score}</td>
                                  <td style={{ textAlign: "right", color: "#555" }}>{u.commentCount}</td>
                                  <td style={{ textAlign: "right", color: "#555" }}>{u.postCount}</td>
                                  <td style={{ textAlign: "right", color: "#053eff" }}>
                                    ${u.reputationUsdc.toFixed(2)}
                                  </td>
                                  <td style={{ textAlign: "right", color: "#0d7a4f", fontWeight: 600 }}>
                                    {fmtMicroUsdc(u.projectedDailyMicroUsdc)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* All 27 Discussion Boards Overview Table */
                    <div style={{ overflowX: "auto" }}>
                      <table
                        cellPadding={6}
                        cellSpacing={0}
                        style={{
                          width: "100%",
                          backgroundColor: "#fff",
                          border: "1px solid #e0e8e8",
                          borderCollapse: "collapse",
                          fontSize: "11px",
                        }}
                      >
                        <thead>
                          <tr style={{ textAlign: "left", color: "#666", borderBottom: "1px solid #d5dede", backgroundColor: "#f8fbfb" }}>
                            <th>Discussion Board</th>
                            <th>Hub</th>
                            <th style={{ textAlign: "right" }}>Prize Pool</th>
                            <th>#1 Leader</th>
                            <th>#2 – #3</th>
                            <th style={{ textAlign: "right" }}>Ranked</th>
                            <th style={{ textAlign: "right" }}>Board Top 30</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredBoards.map((b) => {
                            const first = b.top3[0];
                            const runners = b.top3.slice(1, 3);
                            return (
                              <tr key={b.categoryKey} style={{ borderTop: "1px solid #eef3f3" }}>
                                <td style={{ whiteSpace: "nowrap" }}>
                                  <span
                                    style={{
                                      display: "inline-block",
                                      width: "8px",
                                      height: "8px",
                                      borderRadius: "2px",
                                      backgroundColor: b.accent,
                                      marginRight: "6px",
                                      verticalAlign: "middle",
                                    }}
                                  />
                                  <Link
                                    to={b.pathPrefix}
                                    onClick={() => trackCategoryLinkClick(b.categoryKey, "leaderboard")}
                                    style={{ color: "#111", fontWeight: 700, textDecoration: "none" }}
                                  >
                                    {b.label}
                                  </Link>
                                </td>
                                <td style={{ color: "#777", textTransform: "capitalize" }}>{b.hub}</td>
                                <td style={{ textAlign: "right", color: "#0d7a4f", fontWeight: 600, whiteSpace: "nowrap" }}>
                                  {fmtMicroUsdc(b.poolBalanceMicroUsdc)}
                                </td>
                                <td>
                                  {first ? (
                                    <span>
                                      <Link
                                        to={`/user/${encodeURIComponent(first.username)}`}
                                        style={{ color: "#000", fontWeight: 700, textDecoration: "none" }}
                                      >
                                        {first.username}
                                      </Link>
                                      <Og69Badge verified={first.og69Verified} />{" "}
                                      <span style={{ color: "#828282", fontSize: "10px" }}>
                                        ({first.score} {first.score === 1 ? "pt" : "pts"})
                                      </span>
                                    </span>
                                  ) : (
                                    <span style={{ color: "#aaa" }}>—</span>
                                  )}
                                </td>
                                <td style={{ color: "#555" }}>
                                  {runners.length > 0 ? (
                                    runners.map((r, idx) => (
                                      <span key={r.username}>
                                        {idx > 0 ? ", " : ""}
                                        <Link
                                          to={`/user/${encodeURIComponent(r.username)}`}
                                          style={{ color: "#333", textDecoration: "none" }}
                                        >
                                          {r.username}
                                        </Link>
                                      </span>
                                    ))
                                  ) : (
                                    <span style={{ color: "#aaa" }}>—</span>
                                  )}
                                </td>
                                <td style={{ textAlign: "right", color: "#555" }}>
                                  {b.contributorCount}
                                </td>
                                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                  <button
                                    type="button"
                                    onClick={() => selectBoard(b.categoryKey)}
                                    style={{
                                      fontSize: "10px",
                                      padding: "3px 8px",
                                      cursor: "pointer",
                                      backgroundColor: "#f0f4f4",
                                      border: "1px solid #cfd8d8",
                                      borderRadius: "3px",
                                      fontWeight: 600,
                                      fontFamily: "Verdana, Geneva, sans-serif",
                                    }}
                                  >
                                    Top 30 →
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : globalLoading ? (
                <div style={{ color: "#828282" }}>Loading leaderboard...</div>
              ) : globalError ? (
                <div style={{ color: "#c00" }}>{globalError}</div>
              ) : globalRows.length === 0 ? (
                <div style={{ color: "#828282" }}>No ranked users yet.</div>
              ) : (
                <div style={{ overflowX: "auto" }}>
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
                      {globalRows.map((u, idx) => (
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
                </div>
              )}
    </HnPageShell>
  );
}
