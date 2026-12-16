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
