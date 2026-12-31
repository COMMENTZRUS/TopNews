import { buildAuthHeaders, type ApiFetchOptions } from "../apiClient";
import { getCommentProtocolApiBase } from "./constants";

/**
 * Unified L1 Money & Prize Pools flag (defaults ON).
 * Routes TopNews 3-bucket USDC wallets, 1-click comment tips, and 27 board prize pools
 * directly through Comment Protocol L1 so users have one shared USDC wallet across
 * TopNews, Comment Protocol, and the browser extension — while legacy TopNews balances
 * remain 100% withdrawable from TopNews-API.
 */
export function isUnifiedL1MoneyEnabled(): boolean {
  const raw = String(import.meta.env.VITE_UNIFIED_L1_MONEY ?? "true").trim().toLowerCase();
  return raw !== "false" && raw !== "0" && raw !== "off";
}

export function topNewsBoardTopicKey(categoryKey: string): string {
  return `topnews:${categoryKey.trim().toLowerCase()}`;
}

export async function cpMoneyFetch(
  path: string,
  options: ApiFetchOptions = {},
): Promise<Response> {
  const { token, headers: extraHeaders, json, body, ...rest } = options;
  const headers = buildAuthHeaders(token, extraHeaders);
  let finalBody: BodyInit | null | undefined = body;
  if (json !== undefined) {
    if (!headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    finalBody = JSON.stringify(json);
  }
  const base = getCommentProtocolApiBase().replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return fetch(`${base}${normalizedPath}`, {
    ...rest,
    headers,
    body: finalBody,
  });
}

export function microUsdcStringToNumber(micro?: string | null): number {
  if (!micro) return 0;
  try {
    return Number(BigInt(micro)) / 1_000_000;
  } catch {
    return 0;
  }
}

export interface L1PoolDistributionRow {
  id: string;
  epochDate: string;
  poolBalanceMicroUsdc: string;
  distributedMicroUsdc: string;
  solanaDripMicroUsdc: string;
  ethDripMicroUsdc: string;
  recipientCount: number;
  solanaTxSig?: string | null;
  dailyVoteRoot?: string | null;
  tallyReceiptCid?: string | null;
  tallyTxSignature?: string | null;
  createdAt: string;
}

export interface L1RawPoolDetailResponse {
  pool: {
    id: string;
    topicType: string;
    topicKey: string;
    label: string;
    dailyDistributionBps: number;
    topN: number;
    poolShareBps?: number;
    protocolFeeBps?: number;
    minActivationMicroUsdc?: string;
    solanaBalanceMicroUsdc: string;
    ethBalanceMicroUsdc: string;
    totalBalanceMicroUsdc: string;
    dailyPayoutMicroUsdc: string;
    totalDonatedMicroUsdc: string;
    totalDistributedMicroUsdc: string;
    solanaSplitterProgramId?: string | null;
    solanaSplitterPda?: string | null;
    solanaDepositOwner?: string | null;
    solanaDepositAta?: string | null;
    solanaSplitterVaultAta?: string | null;
    solanaReserveAddress?: string | null;
    solanaRevenueAddress?: string | null;
    solanaUsdcMint: string;
    ethSplitterAddress?: string | null;
    ethDepositAddress?: string | null;
    ethReserveAddress?: string | null;
    ethRevenueAddress?: string | null;
    ethUsdcAddress: string;
  };
  epochDate?: string;
  leaderboard: Array<{
    rank: number;
    userId: string;
    username: string | null;
    score: number;
    postCount?: number;
    commentCount: number;
    og69Verified?: boolean;
    reputationUsdc?: number;
    shareBps: number;
    projectedDailyMicroUsdc: string;
  }>;
  recentDonations: Array<{
    id: string;
    chain: string;
    donorAddress: string;
    donorUsername: string | null;
    amountMicroUsdc: string;
    txHash: string;
    createdAt: string;
  }>;
  recentDistributions?: L1PoolDistributionRow[];
  me: {
    userId: string;
    poolAccruedMicroUsdc: string;
    poolClaimedMicroUsdc: string;
    globalAccruedMicroUsdc: string;
    myRank: number | null;
  } | null;
}

export interface L1RawPoolsListResponse {
  summary: {
    poolCount: number;
    totalTvlMicroUsdc: string;
    totalSolanaMicroUsdc: string;
    totalEthMicroUsdc: string;
    totalDistributedMicroUsdc: string;
    poolShareBps?: number;
    protocolFeeBps?: number;
  };
  pools: Array<{
    id: string;
    topicType: string;
    topicKey: string;
    label: string;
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
  }>;
}

export interface L1RawWalletsMeResponse {
  username: string | null;
  og69Verified?: boolean;
  walletAddress: string | null;
  ethWalletAddress: string | null;
  preferredPayoutChain: string;
  commentEarningsMicroUsdc: string;
  reputationMicroUsdc: string;
  tipJarMicroUsdc: string;
  tipDestination: "comment_earnings" | "reputation" | "tip_jar";
  prizePools?: {
    accruedMicroUsdc: string;
    claimedMicroUsdc: string;
    pools: Array<{
      poolId: string;
      topicType: string;
      topicKey: string;
      label: string;
      accruedMicroUsdc: string;
      claimedMicroUsdc: string;
    }>;
  };
  config: {
    solanaTreasury: string | null;
    ethereumTreasury: string | null;
    revenueSolanaTreasury?: string | null;
    revenueEthereumTreasury?: string | null;
    solanaUsdcMint: string;
    ethereumUsdcContract: string;
  };
  ledger: Array<{
    id: string;
    wallet: string;
    kind: string;
    amountMicroUsdc: string;
    chain?: string | null;
    txHash?: string | null;
    note?: string | null;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    amountMicroUsdc: string;
    chain: string;
    destinationAddress: string;
    status: string;
    payoutTxHash?: string | null;
    createdAt: string;
  }>;
}

export interface GlobalLeaderRow {
  username: string;
  reputationUsdc: number;
  karma: number;
  totalTipsEarnedUsdc: number;
  og69Verified: boolean;
  createdAt: string;
}

export interface GlobalLeaderboardPayload {
  byReputation: GlobalLeaderRow[];
  byKarma: GlobalLeaderRow[];
  byTipsEarned: GlobalLeaderRow[];
}

function roundUsdc6(val: number): number {
  return Math.round(Math.max(0, Number.isFinite(val) ? val : 0) * 1_000_000) / 1_000_000;
}

function parseL1LeaderRow(raw: unknown): GlobalLeaderRow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const username = typeof r.username === "string" ? r.username.trim() : "";
  if (!username) return null;

  const repUsdc =
    typeof r.reputationMicroUsdc === "string"
      ? microUsdcStringToNumber(r.reputationMicroUsdc)
      : typeof r.reputationUsdc === "number" && Number.isFinite(r.reputationUsdc)
        ? r.reputationUsdc
        : 0;

  const tipsMicroStr =
    typeof r.totalTipsEarnedMicroUsdc === "string"
      ? r.totalTipsEarnedMicroUsdc
      : typeof r.tipsEarnedMicroUsdc === "string"
        ? r.tipsEarnedMicroUsdc
        : typeof r.tipsReceivedMicroUsdc === "string"
          ? r.tipsReceivedMicroUsdc
          : null;
  const tipsUsdc =
    tipsMicroStr !== null
      ? microUsdcStringToNumber(tipsMicroStr)
      : typeof r.totalTipsEarnedUsdc === "number" && Number.isFinite(r.totalTipsEarnedUsdc)
        ? r.totalTipsEarnedUsdc
        : typeof r.tipsEarnedUsdc === "number" && Number.isFinite(r.tipsEarnedUsdc)
          ? r.tipsEarnedUsdc
          : 0;

  const karmaRaw = typeof r.karma === "number" ? r.karma : typeof r.score === "number" ? r.score : 0;
  const karma = Number.isFinite(karmaRaw) ? Math.max(0, Math.trunc(karmaRaw)) : 0;

  return {
    username,
    reputationUsdc: roundUsdc6(repUsdc),
    karma,
    totalTipsEarnedUsdc: roundUsdc6(tipsUsdc),
    og69Verified: Boolean(r.og69Verified),
    createdAt: typeof r.createdAt === "string" ? r.createdAt : "",
  };
}

function extractL1LeaderRows(l1Raw: unknown): GlobalLeaderRow[] {
  if (!l1Raw || typeof l1Raw !== "object") return [];
  const root = l1Raw as Record<string, unknown>;
  const lists: unknown[] = [
    root.byReputation,
    root.byKarma,
    root.byTipsEarned,
    root.leaderboard,
    root.leaders,
    root.users,
  ];
  const byKey = new Map<string, GlobalLeaderRow>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const parsed = parseL1LeaderRow(item);
      if (!parsed) continue;
      const key = parsed.username.toLowerCase();
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, parsed);
      } else {
        byKey.set(key, {
          username: prev.username,
          reputationUsdc: Math.max(prev.reputationUsdc, parsed.reputationUsdc),
          karma: Math.max(prev.karma, parsed.karma),
          totalTipsEarnedUsdc: Math.max(prev.totalTipsEarnedUsdc, parsed.totalTipsEarnedUsdc),
          og69Verified: prev.og69Verified || parsed.og69Verified,
          createdAt: prev.createdAt || parsed.createdAt,
        });
      }
    }
  }
  return Array.from(byKey.values());
}

/**
 * Merges Comment Protocol L1 reputation & tip totals into TopNews-API's global leaderboard
 * while gracefully preserving legacy rankings if L1 has no global leaderboard data (M-9).
 */
export function mergeGlobalLeaderboards(
  legacy: GlobalLeaderboardPayload | null,
  l1Raw: unknown,
): GlobalLeaderboardPayload {
  const l1Rows = extractL1LeaderRows(l1Raw);
  if (l1Rows.length === 0) {
    return (
      legacy ?? {
        byReputation: [],
        byKarma: [],
        byTipsEarned: [],
      }
    );
  }

  const merged = new Map<string, GlobalLeaderRow>();
  const addLegacy = (rows: GlobalLeaderRow[] | undefined) => {
    for (const row of rows ?? []) {
      const cleanName = (row.username || "").trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const prev = merged.get(key);
      if (!prev) {
        merged.set(key, { ...row, username: cleanName });
      } else {
        merged.set(key, {
          username: prev.username,
          reputationUsdc: Math.max(prev.reputationUsdc, row.reputationUsdc),
          karma: Math.max(prev.karma, row.karma),
          totalTipsEarnedUsdc: Math.max(prev.totalTipsEarnedUsdc, row.totalTipsEarnedUsdc),
          og69Verified: prev.og69Verified || row.og69Verified,
          createdAt: prev.createdAt || row.createdAt,
        });
      }
    }
  };
  addLegacy(legacy?.byReputation);
  addLegacy(legacy?.byKarma);
  addLegacy(legacy?.byTipsEarned);

  for (const l1 of l1Rows) {
    const key = l1.username.toLowerCase();
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, l1);
    } else {
      const bothOg69 = Boolean(prev.og69Verified || l1.og69Verified);
      const rawCombinedRep = prev.reputationUsdc + l1.reputationUsdc;
      // Avoid double-counting the $100,000 OG69 bonus if both backends already included it.
      const combinedRep =
        bothOg69 && prev.reputationUsdc >= 100_000 && l1.reputationUsdc >= 100_000
          ? rawCombinedRep - 100_000
          : rawCombinedRep;
      merged.set(key, {
        username: prev.username,
        reputationUsdc: roundUsdc6(combinedRep),
        karma: Math.max(prev.karma, l1.karma),
        totalTipsEarnedUsdc: roundUsdc6(prev.totalTipsEarnedUsdc + l1.totalTipsEarnedUsdc),
        og69Verified: bothOg69,
        createdAt: prev.createdAt || l1.createdAt,
      });
    }
  }

  const all = Array.from(merged.values());
  const byReputation = [...all]
    .sort((a, b) => {
      if (b.reputationUsdc !== a.reputationUsdc) return b.reputationUsdc - a.reputationUsdc;
      return b.karma - a.karma;
    })
    .slice(0, 30);

  const byKarma = [...all]
    .sort((a, b) => {
      if (b.karma !== a.karma) return b.karma - a.karma;
      return b.reputationUsdc - a.reputationUsdc;
    })
    .slice(0, 30);

  const tipped = all
    .filter((u) => u.totalTipsEarnedUsdc > 0)
    .sort((a, b) => {
      if (b.totalTipsEarnedUsdc !== a.totalTipsEarnedUsdc) {
        return b.totalTipsEarnedUsdc - a.totalTipsEarnedUsdc;
      }
      return b.reputationUsdc - a.reputationUsdc;
    })
    .slice(0, 30);

  return {
    byReputation,
    byKarma,
    // M-16: Return `tipped` directly so `/leaders?tab=tips` does not display `$0.00` users when no tips exist.
    byTipsEarned: tipped,
  };
}
