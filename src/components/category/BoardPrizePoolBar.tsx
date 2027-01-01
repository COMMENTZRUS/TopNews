import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError, extractErrorMessage, isAbortError } from "../../lib/apiClient";
import { CATEGORY_INSTANCES } from "../../lib/categoryInstances";
import { safeArweaveUrl } from "../../lib/commentProtocol/constants";
import { isPrivateHeadlineBoard } from "../../lib/gatedBoard";
import {
  cpMoneyFetch,
  isUnifiedL1MoneyEnabled,
  topNewsBoardTopicKey,
  type L1PoolDistributionRow,
  type L1RawPoolDetailResponse,
} from "../../lib/commentProtocol/l1Money";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import { safeBigInt } from "../../lib/pohClient";
import { safeSolscanTxHref, truncateRoot } from "../reputation/ReputationSnapshotBanner";
import {
  confirmSolanaSignatureHttp,
  connectInjectedSolanaProvider,
  getInjectedSolanaProvider,
  getSolanaConnectionConfig,
  getSolanaRpcEndpoint,
} from "../../lib/solanaRpc";
import {
  fmtMicroUsdc,
  fmtMinimalPoolAmount,
  parseUsdcMicro,
  shortAddress,
} from "../../lib/usdcFormat";
import {
  CANONICAL_ETHEREUM_USDC_CONTRACT,
  CANONICAL_SOLANA_USDC_MINT,
  createSplUsdcInstructionBuilders,
  getInjectedEthereumProvider,
  getLinkedWalletAddressesForChain,
  isWalletAddressLinkedForChain,
  selectAllSolanaWallets,
  selectEthereumWallet,
  selectSolanaWallet,
  sendEthereumUsdcTransfer,
} from "../../lib/usdcTransfers";
import { Og69Badge } from "../Og69Badge";

type PayoutChain = "solana" | "ethereum";

interface PoolSnapshot {
  id: string;
  categoryKey: string;
  label: string;
  pathPrefix: string;
  dailyDistributionBps: number;
  topN: number;
  poolShareBps: number;
  protocolFeeBps: number;
  solanaBalanceMicroUsdc: string;
  ethBalanceMicroUsdc: string;
  totalBalanceMicroUsdc: string;
  dailyPayoutMicroUsdc: string;
  totalDonatedMicroUsdc: string;
  totalProtocolFeeMicroUsdc: string;
  totalDistributedMicroUsdc: string;
  minActivationMicroUsdc: string;
  solanaSplitterProgramId?: string | null;
  solanaSplitterPda?: string | null;
  solanaVaultAta?: string | null;
  solanaSplitterVaultAta?: string | null;
  solanaReserveAddress: string | null;
  solanaRevenueAddress: string | null;
  solanaUsdcMint: string;
  ethReserveAddress: string | null;
  ethRevenueAddress: string | null;
  ethereumUsdcContract: string;
}

interface LeaderboardRow {
  rank: number;
  userId: string;
  username: string;
  og69Verified: boolean;
  reputationUsdc: number;
  score: number;
  postCount?: number;
  commentCount: number;
  shareBps: number;
  projectedDailyMicroUsdc: string;
}

interface DonationRow {
  id: string;
  chain: string;
  donorAddress: string;
  donorUsername: string | null;
  totalMicroUsdc: string;
  poolMicroUsdc: string;
  protocolFeeMicroUsdc: string;
  txHash: string;
  createdAt: string;
}

interface PoolDetailResponse {
  pool: PoolSnapshot;
  epochDate: string;
  leaderboard: LeaderboardRow[];
  recentDonations: DonationRow[];
  recentDistributions?: L1PoolDistributionRow[];
  me: {
    userId: string;
    username: string;
    poolAccruedMicroUsdc: string;
    poolCollectedMicroUsdc: string;
    globalAccruedMicroUsdc: string;
    myRank: number | null;
  } | null;
}

export type BoardPrizePoolLoadResult =
  | { status: "ok"; dataSource: "l1" | "legacy"; data: PoolDetailResponse }
  | { status: "forbidden" }
  | { status: "unavailable" };

const POOL_CACHE_FRESH_MS = 45_000;
const POOL_CACHE_STALE_MS = 10 * 60_000;
const POOL_SESSION_PREFIX = "tn_pool_v1:";
const DAILY_EPOCH_OFFSET_MS = 8 * 60 * 60_000; // 08:00 UTC (3:00 AM EST / Midnight PST)

function getCurrentPoolEpochDate(nowMs = Date.now()): string {
  return new Date(nowMs - DAILY_EPOCH_OFFSET_MS).toISOString().slice(0, 10);
}

function getMsUntilNextPoolCutoff(nowMs = Date.now()): number {
  const shifted = new Date(nowMs - DAILY_EPOCH_OFFSET_MS);
  const nextCutoffMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) +
    DAILY_EPOCH_OFFSET_MS;
  return Math.max(5_000, nextCutoffMs - nowMs);
}

type CachedPoolEntry = {
  dataSource: "l1" | "legacy";
  data: PoolDetailResponse;
  at: number;
};

const memoryPoolCache = new Map<string, CachedPoolEntry>();

function isCachedEntryCurrentEpoch(entry: CachedPoolEntry | undefined): boolean {
  if (!entry?.data?.pool) return false;
  const cachedEpoch = (entry.data.epochDate || "").trim();
  if (!cachedEpoch) return true;
  return cachedEpoch === getCurrentPoolEpochDate();
}

function readCachedPublicPool(categoryKey: string): CachedPoolEntry | undefined {
  if (isPrivateHeadlineBoard(categoryKey)) return undefined;
  const key = categoryKey.trim().toLowerCase();
  const mem = memoryPoolCache.get(key);
  if (mem) {
    if (Date.now() - mem.at <= POOL_CACHE_STALE_MS && isCachedEntryCurrentEpoch(mem)) {
      return mem;
    }
    memoryPoolCache.delete(key);
  }
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(`${POOL_SESSION_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedPoolEntry;
    if (!parsed?.data?.pool || typeof parsed.at !== "number") return undefined;
    if (Date.now() - parsed.at > POOL_CACHE_STALE_MS || !isCachedEntryCurrentEpoch(parsed)) {
      window.sessionStorage.removeItem(`${POOL_SESSION_PREFIX}${key}`);
      return undefined;
    }
    memoryPoolCache.set(key, parsed);
    return parsed;
  } catch {
    return undefined;
  }
}

function writeCachedPublicPool(
  categoryKey: string,
  dataSource: "l1" | "legacy",
  data: PoolDetailResponse,
): void {
  if (isPrivateHeadlineBoard(categoryKey) || !data?.pool) return;
  const key = categoryKey.trim().toLowerCase();
  const sanitized: PoolDetailResponse = { ...data, me: null };
  const entry: CachedPoolEntry = { dataSource, data: sanitized, at: Date.now() };
  memoryPoolCache.set(key, entry);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(`${POOL_SESSION_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
      /* ignore quota errors */
    }
  }
}

/**
 * Fetches board prize pool details.
 * H-V3-1: Gated private board (`a-rich-mans-news`) NEVER calls `cpMoneyFetch` (public Comment
 * Protocol L1) and requires an explicit `legacyRes?.ok` response before returning pool data.
 */
export async function fetchBoardPrizePoolData(opts: {
  categoryKey: string;
  boardTitle: string;
  token?: string | null;
  signal?: AbortSignal;
  forceFresh?: boolean;
}): Promise<BoardPrizePoolLoadResult> {
  const { categoryKey, boardTitle, token, signal, forceFresh = false } = opts;
  const isGated = isPrivateHeadlineBoard(categoryKey);
  const fetchCache: RequestCache = forceFresh || isGated || Boolean(token) ? "no-store" : "default";

  if (isUnifiedL1MoneyEnabled() && !isGated) {
    const topicKey = topNewsBoardTopicKey(categoryKey);
    const boardInst = CATEGORY_INSTANCES.find(
      (c) => c.categoryKey.toLowerCase() === categoryKey.toLowerCase(),
    );
    const [l1Res, legacyRes] = await Promise.all([
      cpMoneyFetch(
        `/api/pools/board/${encodeURIComponent(topicKey)}?label=${encodeURIComponent(boardTitle)}`,
        { token, cache: fetchCache, signal },
      ).catch(() => null),
      apiFetch(`/pools/${encodeURIComponent(categoryKey)}`, {
        token,
        cache: fetchCache,
        signal,
      }).catch(() => null),
    ]);
    if (signal?.aborted) return { status: "unavailable" };

    const l1Json = l1Res?.ok
      ? ((await l1Res.json().catch(() => null)) as L1RawPoolDetailResponse | null)
      : null;
    const legacyJson = legacyRes?.ok
      ? ((await legacyRes.json().catch(() => null)) as PoolDetailResponse | null)
      : null;

    if (l1Json?.pool) {
      const p = l1Json.pool;
      const legP = legacyJson?.pool;
      const solBal =
        safeBigInt(p.solanaBalanceMicroUsdc, 0n) +
        safeBigInt(legP?.solanaBalanceMicroUsdc, 0n);
      const ethBal =
        safeBigInt(p.ethBalanceMicroUsdc, 0n) +
        safeBigInt(legP?.ethBalanceMicroUsdc, 0n);
      const totalBal = solBal + ethBal;
      const bps = p.dailyDistributionBps || 100;
      const dailyPayout = (totalBal * safeBigInt(bps, 100n)) / 10_000n;
      const topN = Math.max(1, Number(p.topN) || Number(legP?.topN) || 30);
      const usingL1Leaderboard = Array.isArray(l1Json.leaderboard) && l1Json.leaderboard.length > 0;
      const rawLeaderboard: LeaderboardRow[] =
        usingL1Leaderboard
          ? l1Json.leaderboard.map((r) => ({
              rank: r.rank,
              userId: r.userId,
              username: r.username || r.userId.slice(0, 8),
              og69Verified: Boolean(r.og69Verified),
              reputationUsdc: r.reputationUsdc ?? 0,
              score: r.score,
              postCount: r.postCount ?? 0,
              commentCount: r.commentCount,
              shareBps: r.shareBps,
              projectedDailyMicroUsdc: r.projectedDailyMicroUsdc,
            }))
          : (legacyJson?.leaderboard ?? []);

      // Recalculate each leaderboard row's Est. Daily from the combined L1 + legacy dailyPayout & topN (M-10).
      const slots = BigInt(topN);
      const perSlot = dailyPayout > 0n ? dailyPayout / slots : 0n;
      const eligibleCount = Math.min(rawLeaderboard.length, topN);
      const dust =
        eligibleCount === topN && perSlot > 0n ? dailyPayout - perSlot * slots : 0n;
      const l1Leaderboard: LeaderboardRow[] = rawLeaderboard.map((entry, idx) => ({
        ...entry,
        projectedDailyMicroUsdc:
          idx < topN && perSlot > 0n
            ? (idx === 0 ? perSlot + dust : perSlot).toString()
            : "0",
      }));

      const combinedDonations: DonationRow[] = l1Json.recentDonations.map((d) => ({
        id: d.id,
        chain: d.chain,
        donorAddress: d.donorAddress,
        donorUsername: d.donorUsername,
        totalMicroUsdc: d.amountMicroUsdc,
        poolMicroUsdc: d.amountMicroUsdc,
        protocolFeeMicroUsdc: "0",
        txHash: d.txHash,
        createdAt: d.createdAt,
      }));

      const mergedDistsById = new Map<string, L1PoolDistributionRow>();
      for (const row of [
        ...(Array.isArray(l1Json.recentDistributions) ? l1Json.recentDistributions : []),
        ...(Array.isArray(legacyJson?.recentDistributions) ? legacyJson.recentDistributions : []),
      ]) {
        if (row && row.id && !mergedDistsById.has(row.id)) {
          mergedDistsById.set(row.id, row);
        }
      }
      const combinedDistributions: L1PoolDistributionRow[] = Array.from(mergedDistsById.values())
        .sort((a, b) => {
          const epochCmp = String(b.epochDate || "").localeCompare(String(a.epochDate || ""));
          if (epochCmp !== 0) return epochCmp;
          return (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0);
        })
        .slice(0, 10);

      const normalized: PoolDetailResponse = {
        pool: {
          id: p.id,
          categoryKey,
          label: p.label || boardTitle,
          pathPrefix: boardInst?.pathPrefix ?? `/${categoryKey.toLowerCase()}`,
          dailyDistributionBps: bps,
          topN,
          poolShareBps: p.poolShareBps ?? 9650,
          protocolFeeBps: p.protocolFeeBps ?? 350,
          solanaBalanceMicroUsdc: solBal.toString(),
          ethBalanceMicroUsdc: ethBal.toString(),
          totalBalanceMicroUsdc: totalBal.toString(),
          dailyPayoutMicroUsdc: dailyPayout.toString(),
          totalDonatedMicroUsdc: (
            safeBigInt(p.totalDonatedMicroUsdc, 0n) +
            safeBigInt(legP?.totalDonatedMicroUsdc, 0n)
          ).toString(),
          totalProtocolFeeMicroUsdc: legP?.totalProtocolFeeMicroUsdc ?? "0",
          totalDistributedMicroUsdc: (
            safeBigInt(p.totalDistributedMicroUsdc, 0n) +
            safeBigInt(legP?.totalDistributedMicroUsdc, 0n)
          ).toString(),
          minActivationMicroUsdc: p.minActivationMicroUsdc ?? "1000000",
          solanaSplitterProgramId: p.solanaSplitterProgramId ?? legP?.solanaSplitterProgramId ?? null,
          solanaSplitterPda: p.solanaSplitterPda ?? legP?.solanaSplitterPda ?? null,
          solanaVaultAta:
            (p.solanaSplitterPda ? p.solanaDepositAta ?? null : null) ??
            p.solanaSplitterVaultAta ??
            legP?.solanaVaultAta ??
            legP?.solanaSplitterVaultAta ??
            null,
          solanaSplitterVaultAta: p.solanaSplitterVaultAta ?? legP?.solanaSplitterVaultAta ?? null,
          solanaReserveAddress: p.solanaReserveAddress ?? p.solanaDepositOwner ?? null,
          solanaRevenueAddress: p.solanaRevenueAddress ?? null,
          solanaUsdcMint: p.solanaUsdcMint,
          ethReserveAddress: p.ethReserveAddress ?? p.ethDepositAddress ?? null,
          ethRevenueAddress: p.ethRevenueAddress ?? null,
          ethereumUsdcContract: p.ethUsdcAddress,
        },
        epochDate: l1Json.epochDate ?? legacyJson?.epochDate ?? "",
        leaderboard: l1Leaderboard,
        recentDonations: combinedDonations,
        recentDistributions: combinedDistributions,
        me:
          l1Json.me || legacyJson?.me
            ? {
                userId: l1Json.me?.userId ?? legacyJson?.me?.userId ?? "",
                username: legacyJson?.me?.username ?? "",
                poolAccruedMicroUsdc: (
                  safeBigInt(l1Json.me?.poolAccruedMicroUsdc, 0n) +
                  safeBigInt(legacyJson?.me?.poolAccruedMicroUsdc, 0n)
                ).toString(),
                poolCollectedMicroUsdc: (
                  safeBigInt(l1Json.me?.poolClaimedMicroUsdc, 0n) +
                  safeBigInt(legacyJson?.me?.poolCollectedMicroUsdc, 0n)
                ).toString(),
                globalAccruedMicroUsdc: (
                  safeBigInt(l1Json.me?.globalAccruedMicroUsdc, 0n) +
                  safeBigInt(legacyJson?.me?.globalAccruedMicroUsdc, 0n)
                ).toString(),
                myRank: usingL1Leaderboard
                  ? (l1Json.me?.myRank ?? null)
                  : (legacyJson?.me?.myRank ?? l1Json.me?.myRank ?? null),
              }
            : null,
      };

      return { status: "ok", dataSource: "l1", data: normalized };
    }

    if (legacyJson?.pool) {
      return { status: "ok", dataSource: "legacy", data: legacyJson };
    }
    return { status: "unavailable" };
  }

  const legacyRes = await apiFetch(`/pools/${encodeURIComponent(categoryKey)}`, {
    token,
    cache: fetchCache,
    signal,
  }).catch(() => null);
  if (signal?.aborted) return { status: "unavailable" };
  if (legacyRes?.status === 401 || legacyRes?.status === 403) {
    return { status: "forbidden" };
  }
  if (!legacyRes?.ok) {
    return { status: "unavailable" };
  }
  const json = (await legacyRes.json().catch(() => null)) as PoolDetailResponse | null;
  if (!json?.pool) {
    return { status: "unavailable" };
  }
  return { status: "ok", dataSource: "legacy", data: json };
}

type Props = {
  categoryKey: string;
  boardTitle: string;
};

export const BoardPrizePoolBar: React.FC<Props> = ({ categoryKey, boardTitle }) => {
  const { authenticated, user, login, getAccessToken, linkWallet } = usePrivy();
  const { wallets } = useWallets();
  const { search } = useLocation();
  const isGatedBoard = isPrivateHeadlineBoard(categoryKey);

  const initialPoolCache = isGatedBoard ? undefined : readCachedPublicPool(categoryKey);
  const [data, setData] = useState<PoolDetailResponse | null>(() => initialPoolCache?.data ?? null);
  const [dataSource, setDataSource] = useState<"l1" | "legacy">(() =>
    initialPoolCache?.dataSource ?? (isUnifiedL1MoneyEnabled() && !isGatedBoard ? "l1" : "legacy"),
  );
  const [forbidden, setForbidden] = useState(false);
  const [modalOpen, setModalOpen] = useState<boolean>(
    () => new URLSearchParams(search).get("donate") === "1",
  );
  const [modalTab, setModalTab] = useState<"donate" | "leaderboard">("donate");
  const [showManualVerify, setShowManualVerify] = useState(false);
  const [showTallyProofs, setShowTallyProofs] = useState(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const lastLoadAtRef = useRef(0);
  const personalLoadedKeyRef = useRef<string | null>(null);
  const copiedAddrTimerRef = useRef<number | null>(null);
  // H-26: Guard all async `loadPool` writes with active board key + monotonic request sequence
  // so stale fetches from a previous board can never overwrite the active board's reserve address/state.
  const activeCategoryRef = useRef(categoryKey);
  activeCategoryRef.current = categoryKey;
  const loadSeqRef = useRef(0);

  const [donateChain, setDonateChain] = useState<PayoutChain>("solana");
  const [donateAmount, setDonateAmount] = useState("1,000");
  const [manualTxHash, setManualTxHash] = useState("");
  const [donateBusy, setDonateBusy] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [injectedSolAddress, setInjectedSolAddress] = useState<string | null>(null);
  const [injectedEthAddress, setInjectedEthAddress] = useState<string | null>(null);
  const [donateMsg, setDonateMsg] = useState<string | null>(null);
  const [donateErr, setDonateErr] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  useEffect(() => {
    return () => {
      if (copiedAddrTimerRef.current !== null) {
        window.clearTimeout(copiedAddrTimerRef.current);
        copiedAddrTimerRef.current = null;
      }
    };
  }, []);

  // Sync `?donate=1` when navigating between boards or links
  useEffect(() => {
    if (new URLSearchParams(search).get("donate") === "1") {
      setModalTab("donate");
      setModalOpen(true);
    }
  }, [search]);

  // Reset board-scoped state when switching category boards (hydrating instantly from cache for public boards)
  useEffect(() => {
    loadSeqRef.current += 1;
    personalLoadedKeyRef.current = null;
    const cached = isGatedBoard ? undefined : readCachedPublicPool(categoryKey);
    setData(cached?.data ?? null);
    setDataSource(
      cached?.dataSource ?? (isUnifiedL1MoneyEnabled() && !isGatedBoard ? "l1" : "legacy"),
    );
    setForbidden(false);
    setDonateMsg(null);
    setDonateErr(null);
    setManualTxHash("");
  }, [categoryKey, isGatedBoard]);

  useEffect(() => {
    personalLoadedKeyRef.current = null;
  }, [authenticated, user?.id]);

  const linkedSolAddrsForUi = getLinkedWalletAddressesForChain(user, wallets, "solana");
  const privySolWallet =
    authenticated && linkedSolAddrsForUi.length > 0
      ? selectSolanaWallet(wallets, linkedSolAddrsForUi)
      : selectSolanaWallet(wallets);
  const privyEthWallet = selectEthereumWallet(wallets);
  const validInjectedSolAddress =
    injectedSolAddress &&
    (!authenticated ||
      linkedSolAddrsForUi.length === 0 ||
      isWalletAddressLinkedForChain("solana", injectedSolAddress, linkedSolAddrsForUi))
      ? injectedSolAddress
      : null;
  const activeSolAddress =
    validInjectedSolAddress || privySolWallet?.address || privySolWallet?.walletAddress || null;
  const activeEthAddress =
    injectedEthAddress || privyEthWallet?.address || privyEthWallet?.walletAddress || null;
  const activeChainAddress = donateChain === "solana" ? activeSolAddress : activeEthAddress;

  const shortAddr = (addr: string) => shortAddress(addr, 4, 4);

  const handleConnectWalletInModal = async () => {
    setDonateErr(null);
    setDonateMsg(null);
    setConnectBusy(true);
    try {
      if (donateChain === "solana") {
        const found = getInjectedSolanaProvider(
          activeSolAddress,
          privySolWallet?.walletClientType,
        );
        if (found) {
          const addr = await connectInjectedSolanaProvider(found.provider, false);
          if (addr) {
            setInjectedSolAddress(addr);
            setDonateMsg(`Connected ${found.label} (${shortAddr(addr)}).`);
            return;
          }
        }
        if (authenticated) {
          linkWallet("solana-only");
        } else {
          setDonateErr(
            "Phantom / Solflare browser extension was not detected in this browser window. Unlock Phantom and refresh, or use manual transfer below.",
          );
        }
      } else {
        const ethProvider = getInjectedEthereumProvider();
        if (ethProvider) {
          const accounts = (await ethProvider.request({
            method: "eth_requestAccounts",
          })) as string[];
          if (accounts?.[0]) {
            setInjectedEthAddress(accounts[0]);
            setDonateMsg(`Connected Ethereum wallet ${shortAddr(accounts[0])}.`);
            return;
          }
        }
        if (authenticated) {
          linkWallet("ethereum-only");
        } else {
          setDonateErr("Install MetaMask or Coinbase Wallet (or sign in to connect an Ethereum wallet).");
        }
      }
    } catch (err) {
      setDonateErr(extractErrorMessage(err, "Could not connect wallet."));
    } finally {
      setConnectBusy(false);
    }
  };

  const loadPool = useCallback(
    async (opts?: { forceFresh?: boolean; includePersonal?: boolean; signal?: AbortSignal }) => {
      const signal = opts?.signal;
      const reqCategory = categoryKey;
      const reqSeq = ++loadSeqRef.current;
      const isStale = () =>
        Boolean(signal?.aborted) ||
        activeCategoryRef.current !== reqCategory ||
        loadSeqRef.current !== reqSeq;

      lastLoadAtRef.current = Date.now();
      try {
        const isGated = isPrivateHeadlineBoard(reqCategory);
        const forceFresh = Boolean(opts?.forceFresh);
        const includePersonal = Boolean(opts?.includePersonal);

        // 1. Consume early inline HTML edge-pool prefetch on first paint when available (unified or legacy).
        if (!forceFresh && !isGated && typeof window !== "undefined") {
          const win = window as Window & {
            __tnPrefetchPool?: {
              key: string;
              unified?: boolean;
              at?: number;
              promise: Promise<
                | { dataSource?: "l1" | "legacy"; data?: PoolDetailResponse }
                | PoolDetailResponse
                | null
              >;
            };
          };
          const wantsUnified = isUnifiedL1MoneyEnabled();
          const earlySlot = win.__tnPrefetchPool;
          const earlyFresh = !earlySlot?.at || Date.now() - earlySlot.at <= 15_000;
          if (earlySlot && !earlyFresh) {
            win.__tnPrefetchPool = undefined;
          } else if (
            earlySlot?.key === reqCategory &&
            Boolean(earlySlot.unified) === wantsUnified
          ) {
            win.__tnPrefetchPool = undefined;
            const earlyPayload = await earlySlot.promise.catch(() => null);
            if (!isStale() && earlyPayload) {
              if ("data" in earlyPayload && earlyPayload.data?.pool) {
                const src = earlyPayload.dataSource === "legacy" ? "legacy" : "l1";
                setForbidden(false);
                setDataSource(src);
                setData(earlyPayload.data);
                writeCachedPublicPool(reqCategory, src, earlyPayload.data);
                if (!authenticated || !includePersonal) return;
              } else if ("pool" in earlyPayload && earlyPayload.pool) {
                setForbidden(false);
                setDataSource("legacy");
                setData(earlyPayload);
                writeCachedPublicPool(reqCategory, "legacy", earlyPayload);
                if (!authenticated || !includePersonal) return;
              }
            }
          }
        }

        // 2. Public/bar reads hit a SINGLE CDN-cached edge pool endpoint (s-maxage=30,
        // stale-while-revalidate=120) instead of 2 parallel `no-store` origin calls on every
        // mount/focus. Personal `me` state is loaded lazily when the user opens the modal.
        const useCdnEdgePool =
          !forceFresh &&
          !isGated &&
          !(authenticated && includePersonal) &&
          !import.meta.env.DEV &&
          import.meta.env.MODE !== "test";
        if (useCdnEdgePool) {
          const edgeParams = new URLSearchParams({
            cat: reqCategory,
            ...(isUnifiedL1MoneyEnabled() ? { unified: "1", label: boardTitle } : {}),
          });
          const edgeRes = await fetch(`/api/edge-pool?${edgeParams.toString()}`, {
            signal,
          }).catch(() => null);
          if (edgeRes?.ok) {
            const edgePayload = (await edgeRes.json().catch(() => null)) as
              | { dataSource?: "l1" | "legacy"; data?: PoolDetailResponse }
              | PoolDetailResponse
              | null;
            if (!isStale() && edgePayload) {
              if ("data" in edgePayload && edgePayload.data?.pool) {
                const src = edgePayload.dataSource === "legacy" ? "legacy" : "l1";
                setForbidden(false);
                setDataSource(src);
                setData(edgePayload.data);
                writeCachedPublicPool(reqCategory, src, edgePayload.data);
                return;
              }
              if ("pool" in edgePayload && edgePayload.pool) {
                setForbidden(false);
                setDataSource("legacy");
                setData(edgePayload);
                writeCachedPublicPool(reqCategory, "legacy", edgePayload);
                return;
              }
            }
          }
        }

        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        if (isStale()) return;

        const result = await fetchBoardPrizePoolData({
          categoryKey: reqCategory,
          boardTitle,
          token,
          forceFresh,
          signal,
        });
        if (isStale()) return;
        if (result.status === "forbidden") {
          setForbidden(true);
          setData(null);
          return;
        }
        if (result.status === "ok") {
          setForbidden(false);
          setDataSource(result.dataSource);
          setData(result.data);
          writeCachedPublicPool(reqCategory, result.dataSource, result.data);
        } else if (isGated) {
          setData(null);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (reqCategory === "a-rich-mans-news" && !isStale()) {
          setForbidden(true);
        }
        /* non-blocking: never disrupt feed rendering */
      }
    },
    [authenticated, getAccessToken, categoryKey, boardTitle],
  );

  useEffect(() => {
    const controller = new AbortController();
    const shouldIncludePersonal = modalOpen && authenticated;
    if (shouldIncludePersonal) {
      personalLoadedKeyRef.current = `${categoryKey}:${user?.id || "auth"}`;
    }
    const cached = isGatedBoard ? undefined : readCachedPublicPool(categoryKey);
    const hasFreshPublicCache = Boolean(
      cached && !shouldIncludePersonal && Date.now() - cached.at < POOL_CACHE_FRESH_MS,
    );
    if (!hasFreshPublicCache) {
      void loadPool({
        includePersonal: shouldIncludePersonal,
        signal: controller.signal,
      });
    } else {
      lastLoadAtRef.current = cached!.at;
    }
    const maybeRefresh = () => {
      if (controller.signal.aborted) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (Date.now() - lastLoadAtRef.current < 30_000) return;
      void loadPool({
        includePersonal: modalOpen && authenticated,
        signal: controller.signal,
      });
    };
    document.addEventListener("visibilitychange", maybeRefresh);
    window.addEventListener("focus", maybeRefresh);
    // Automatically refresh open tabs 35s after the 08:00 UTC (3:00 AM EST) daily drip cutoff.
    const rolloverTimer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      void loadPool({
        forceFresh: true,
        includePersonal: modalOpen && authenticated,
        signal: controller.signal,
      });
    }, getMsUntilNextPoolCutoff() + 35_000);
    return () => {
      controller.abort();
      window.clearTimeout(rolloverTimer);
      document.removeEventListener("visibilitychange", maybeRefresh);
      window.removeEventListener("focus", maybeRefresh);
    };
  }, [loadPool, modalOpen, authenticated, categoryKey, isGatedBoard, user?.id]);

  // M-6: Ensure personal `me` data loads whenever the modal is open (including `?donate=1` deep-links
  // or after deferred Privy hydration flips `authenticated` to true).
  useEffect(() => {
    if (!modalOpen || !authenticated) return;
    if (data && data.me) return;
    const personalKey = `${categoryKey}:${user?.id || "auth"}`;
    if (personalLoadedKeyRef.current === personalKey) return;
    personalLoadedKeyRef.current = personalKey;
    const controller = new AbortController();
    void loadPool({ includePersonal: true, signal: controller.signal });
    return () => controller.abort();
  }, [modalOpen, authenticated, data, categoryKey, user?.id, loadPool]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    let focusTimer: number | null = null;
    if (modalTab === "donate") {
      focusTimer = window.setTimeout(() => {
        amountInputRef.current?.focus();
        amountInputRef.current?.select();
      }, 20);
    }
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
    };
  }, [modalOpen, modalTab]);

  const isL1FallbackToLegacy =
    !isGatedBoard && isUnifiedL1MoneyEnabled() && dataSource === "legacy";

  const verifyDonation = async (chain: PayoutChain, txHash: string) => {
    if (isL1FallbackToLegacy) {
      throw new Error(
        "Unified L1 prize pool service is temporarily offline. Retry to reconnect before verifying donations.",
      );
    }
    const token = authenticated ? await getAccessToken().catch(() => null) : null;
    const res =
      dataSource === "l1"
        ? await cpMoneyFetch("/api/pools/donate", {
            method: "POST",
            token,
            json: {
              topicType: "board",
              topicKey: topNewsBoardTopicKey(categoryKey),
              label: boardTitle,
              chain,
              txHash: txHash.trim(),
            },
          })
        : await apiFetch("/pools/donate", {
            method: "POST",
            token,
            json: { categoryKey, chain, txHash: txHash.trim() },
          });
    if (!res.ok) {
      throw new Error(await extractApiError(res, `Donation verification failed (${res.status})`));
    }
    const json = (await res.json().catch(() => null)) as {
      donation?: { poolMicroUsdc: string; protocolFeeMicroUsdc: string };
    } | null;
    const poolCredited = json?.donation?.poolMicroUsdc
      ? fmtMicroUsdc(json.donation.poolMicroUsdc)
      : "96.5%";
    const feeCredited = json?.donation?.protocolFeeMicroUsdc
      ? fmtMicroUsdc(json.donation.protocolFeeMicroUsdc)
      : "3.5%";
    setDonateMsg(
      `Verified on-chain! Added ${poolCredited} USDC to the ${boardTitle} prize pool (${feeCredited} protocol fee).`,
    );
    setManualTxHash("");
    await loadPool({ forceFresh: true });
  };

  const handleWalletDonate = async () => {
    if (!data || donateBusy) return;
    if (isL1FallbackToLegacy) {
      setDonateErr(
        "Unified L1 prize pool service is temporarily offline — donations are paused so funds are never sent to a legacy treasury. Click Retry above once L1 is back.",
      );
      return;
    }
    if (!authenticated) {
      login?.();
      setDonateErr(
        "Sign in and link your wallet first before donating USDC so your transaction can be verified.",
      );
      return;
    }
    setDonateErr(null);
    setDonateMsg(null);
    const totalMicro = parseUsdcMicro(donateAmount);
    if (!totalMicro) {
      setDonateErr("Enter a valid USDC amount (minimum $0.01).");
      return;
    }

    const { pool } = data;
    setDonateBusy(true);
    try {
      if (donateChain === "solana") {
        const reserveAddr = pool.solanaReserveAddress;
        const revenueAddr = pool.solanaRevenueAddress || reserveAddr;
        if (!reserveAddr) {
          throw new Error("Solana prize pool reserve address is not configured yet.");
        }
        if (pool.solanaUsdcMint !== CANONICAL_SOLANA_USDC_MINT) {
          throw new Error("Invalid Solana USDC mint configured on server.");
        }

        const linkedSolAddrs = getLinkedWalletAddressesForChain(user, wallets, "solana");
        if (linkedSolAddrs.length === 0) {
          linkWallet("solana-only");
          throw new Error(
            "No Solana wallet is linked to your account yet. Link your Solana wallet first before sending USDC so your donation can be verified.",
          );
        }

        // H-9: Prefer linked external -> linked embedded wallets over any unlinked browser extension.
        const linkedSolCandidates = selectAllSolanaWallets(wallets, linkedSolAddrs).filter((w) => {
          const addr = (w.address || w.walletAddress || "").trim();
          return Boolean(addr && isWalletAddressLinkedForChain("solana", addr, linkedSolAddrs));
        });
        const linkedExternalWallet = linkedSolCandidates.find((w) => !w.isEmbedded) ?? null;
        const liveLinkedSignerWallet =
          linkedSolCandidates.find(
            (w) =>
              Boolean(solanaSignTransactionFromWallet(w)) &&
              (w.signerSource === "live" || w.isEmbedded),
          ) ??
          linkedSolCandidates.find((w) => Boolean(solanaSignTransactionFromWallet(w))) ??
          null;

        const foundInjected = getInjectedSolanaProvider(
          linkedExternalWallet?.address || activeSolAddress,
          linkedExternalWallet?.walletClientType || privySolWallet?.walletClientType,
          {
            allowedAddresses: linkedSolAddrs,
            requireAddressMatch: !linkedExternalWallet,
          },
        );
        const injected = foundInjected?.provider ?? null;

        let payerAddress: string | undefined;
        let useInjected = false;
        let unlinkedExtensionAddr: string | null = null;
        const signTx = solanaSignTransactionFromWallet(liveLinkedSignerWallet);

        if (injected) {
          setDonateMsg(`Connecting ${foundInjected?.label || "Solana wallet"}...`);
          const connectedAddr =
            (await connectInjectedSolanaProvider(injected, false).catch(() => null)) ||
            injected.publicKey?.toBase58() ||
            undefined;
          if (connectedAddr && isWalletAddressLinkedForChain("solana", connectedAddr, linkedSolAddrs)) {
            payerAddress = connectedAddr;
            setInjectedSolAddress(connectedAddr);
            useInjected = true;
          } else if (connectedAddr) {
            unlinkedExtensionAddr = connectedAddr;
          }
        }
        if (!useInjected) {
          const fallbackAddr =
            liveLinkedSignerWallet?.address || liveLinkedSignerWallet?.walletAddress;
          if (
            fallbackAddr &&
            signTx &&
            isWalletAddressLinkedForChain("solana", fallbackAddr, linkedSolAddrs) &&
            (liveLinkedSignerWallet?.isEmbedded ||
              liveLinkedSignerWallet?.signerSource === "live" ||
              !unlinkedExtensionAddr)
          ) {
            payerAddress = fallbackAddr;
          } else if (unlinkedExtensionAddr) {
            throw new Error(
              `Active ${foundInjected?.label || "Solana"} wallet (${shortAddr(unlinkedExtensionAddr)}) is not linked to your account. Switch accounts to a linked Solana wallet (${linkedSolAddrs.map(shortAddr).join(", ")}) or link this wallet first before sending USDC.`,
            );
          } else {
            throw new Error(
              "Phantom / Solflare extension was not detected or connection was cancelled. Unlock your extension and retry, or use manual transfer below.",
            );
          }
        }
        if (!payerAddress) throw new Error("Could not read Solana wallet address.");

        // H-16: Verify active Solana sender is linked to Privy BEFORE signing/broadcasting.
        if (!isWalletAddressLinkedForChain("solana", payerAddress, linkedSolAddrs)) {
          throw new Error(
            `Active ${foundInjected?.label || "Solana"} wallet (${shortAddr(payerAddress)}) is not linked to your account. Switch accounts to a linked Solana wallet (${linkedSolAddrs.map(shortAddr).join(", ")}) or link this wallet first before sending USDC.`,
          );
        }

        setDonateMsg("Preparing Solana USDC transaction...");
        const rpcToken = authenticated ? await getAccessToken().catch(() => null) : null;
        // M-11: TopNews-API's `/wallets/solana-rpc` proxy strictly requires Bearer auth for
        // `getMultipleAccounts` & `sendTransaction`; fail before prompting signature if token is missing.
        const usingDefaultRpcProxy = !(
          import.meta.env.VITE_SOLANA_RPC_URL as string | undefined
        )?.trim();
        if (usingDefaultRpcProxy && !rpcToken) {
          login?.();
          throw new Error("Session expired. Please sign in again before donating Solana USDC.");
        }
        const { Connection, Transaction } = await import("@solana/web3.js");
        const { PublicKey, fromPk, fromAta, findAta, makeCreateAtaIx, makeTransferIx } =
          await createSplUsdcInstructionBuilders(payerAddress);
        const connection = new Connection(
          getSolanaRpcEndpoint(),
          getSolanaConnectionConfig(rpcToken),
        );
        const reservePk = new PublicKey(reserveAddr);
        const revenuePk = new PublicKey(revenueAddr || reserveAddr);
        const reserveAta = findAta(reservePk);

        try {
          const balRes = await connection.getTokenAccountBalance(fromAta, "confirmed");
          const availMicro = safeBigInt(balRes?.value?.amount, 0n);
          if (availMicro < totalMicro) {
            throw new Error(
              `Insufficient USDC balance in ${shortAddr(payerAddress)} (available: ${fmtMicroUsdc(availMicro)} USDC, requested: ${fmtMicroUsdc(totalMicro)} USDC).`,
            );
          }
        } catch (balErr) {
          if (balErr instanceof Error && balErr.message.startsWith("Insufficient USDC balance")) {
            throw balErr;
          }
        }

        const poolShareBps = safeBigInt(pool.poolShareBps || 9650, 9650n);
        const poolMicro = (totalMicro * poolShareBps) / 10_000n;
        const feeMicro = totalMicro - poolMicro;

        const tx = new Transaction();
        if (revenueAddr && revenueAddr !== reserveAddr && feeMicro > 0n) {
          const revenueAta = findAta(revenuePk);
          const [reserveAtaInfo, revenueAtaInfo] = await connection
            .getMultipleAccountsInfo([reserveAta, revenueAta], "confirmed")
            .catch(() => [null, null]);
          if (!reserveAtaInfo) tx.add(makeCreateAtaIx(reserveAta, reservePk));
          tx.add(makeTransferIx(reserveAta, poolMicro));
          if (!revenueAtaInfo) tx.add(makeCreateAtaIx(revenueAta, revenuePk));
          tx.add(makeTransferIx(revenueAta, feeMicro));
        } else {
          const reserveAtaInfo = await connection
            .getAccountInfo(reserveAta, "confirmed")
            .catch(() => null);
          if (!reserveAtaInfo) tx.add(makeCreateAtaIx(reserveAta, reservePk));
          tx.add(makeTransferIx(reserveAta, totalMicro));
        }

        const { blockhash } = await connection.getLatestBlockhash("confirmed");
        tx.recentBlockhash = blockhash;
        tx.feePayer = fromPk;

        setDonateMsg("Approve the USDC prize pool donation in your Solana wallet...");
        let sig = "";
        if (useInjected && injected) {
          if (injected.signAndSendTransaction) {
            const res = await injected.signAndSendTransaction(tx);
            sig = typeof res === "string" ? res : String(res?.signature || "");
          } else if (injected.signTransaction) {
            const signed = await injected.signTransaction(tx);
            sig = await connection.sendRawTransaction(signed.serialize());
          } else {
            throw new Error("Connected Solana wallet does not support transaction signing.");
          }
        } else if (signTx) {
          const signed = await signTx(tx);
          sig = await connection.sendRawTransaction(signed.serialize());
        } else {
          throw new Error("Solana wallet signer unavailable.");
        }
        if (!sig) {
          throw new Error("Wallet did not return a Solana transaction signature.");
        }

        setManualTxHash(sig);
        setDonateMsg(`Sent Solana tx ${sig.slice(0, 12)}… waiting for finalization...`);
        try {
          await confirmSolanaSignatureHttp(connection, sig, "finalized");
          await verifyDonation("solana", sig);
        } catch (solConfirmOrVerifyErr) {
          setShowManualVerify(true);
          throw solConfirmOrVerifyErr;
        }
      } else {
        const ethReserve = pool.ethReserveAddress;
        if (!ethReserve || !/^0x[a-fA-F0-9]{40}$/.test(ethReserve)) {
          throw new Error("Ethereum prize pool reserve address is not configured yet.");
        }
        if (pool.ethereumUsdcContract.toLowerCase() !== CANONICAL_ETHEREUM_USDC_CONTRACT) {
          throw new Error("Invalid Ethereum USDC contract configured on server.");
        }
        const linkedEthAddrs = getLinkedWalletAddressesForChain(user, wallets, "ethereum");
        if (linkedEthAddrs.length === 0) {
          linkWallet("ethereum-only");
          throw new Error(
            "No Ethereum wallet is linked to your account yet. Link your Ethereum wallet first before sending USDC so your donation can be verified.",
          );
        }
        const txHash = await sendEthereumUsdcTransfer({
          recipientAddress: ethReserve,
          amountMicro: totalMicro,
          allowedFromAddresses: linkedEthAddrs,
          unlinkedWalletMessage: (activeAddr) =>
            `Active Ethereum wallet (${shortAddr(activeAddr)}) is not linked to your account. Switch your wallet extension to a linked Ethereum wallet (${linkedEthAddrs.map(shortAddr).join(", ")}) or link this wallet first before sending USDC.`,
          onAwaitingApproval: () => setDonateMsg("Approve the USDC transfer in your Ethereum wallet..."),
          noProviderMessage:
            "No Ethereum browser wallet detected. Send USDC-ETH to the reserve address below and paste the tx hash.",
        });

        setManualTxHash(txHash);
        setShowManualVerify(true);
        setDonateMsg(
          `Submitted Ethereum tx ${txHash.slice(0, 14)}… Once it reaches 12 confirmations (~2.5 min), click "Verify Tx" below to credit the pool.`,
        );
      }
    } catch (err) {
      setDonateErr(extractErrorMessage(err, "Donation failed."));
    } finally {
      setDonateBusy(false);
    }
  };

  if (forbidden || (isGatedBoard && !data)) return null;

  const pool = data?.pool ?? null;
  const leaderboard = data?.leaderboard ?? [];
  const recentDonations = data?.recentDonations ?? [];
  const recentDistributions = data?.recentDistributions ?? [];
  const me = data?.me ?? null;

  const totalMicro = safeBigInt(pool?.totalBalanceMicroUsdc, 0n);
  const dailyMicro = safeBigInt(pool?.dailyPayoutMicroUsdc, 0n);
  const topN = pool?.topN ?? 30;
  const perSlotMicro = dailyMicro / safeBigInt(Math.max(1, topN), 30n);
  const dailyBps = pool?.dailyDistributionBps ?? 100;
  const dailyPct = (dailyBps / 100).toFixed(dailyBps % 100 === 0 ? 0 : 2);
  const reserveAddr =
    donateChain === "solana" ? pool?.solanaReserveAddress ?? null : pool?.ethReserveAddress ?? null;

  const parsedInputMicro = parseUsdcMicro(donateAmount);
  const poolShareBps = safeBigInt(pool?.poolShareBps ?? 9650, 9650n);
  const feePctLabel = `${((10_000 - Number(poolShareBps)) / 100).toFixed(1).replace(/\.0$/, "")}%`;
  const poolPctLabel = `${(Number(poolShareBps) / 100).toFixed(1).replace(/\.0$/, "")}%`;
  const previewPoolMicro = parsedInputMicro ? (parsedInputMicro * poolShareBps) / 10_000n : null;
  const previewFeeMicro =
    parsedInputMicro && previewPoolMicro !== null ? parsedInputMicro - previewPoolMicro : null;

  const minimalDisplay = fmtMinimalPoolAmount(totalMicro);

  const openDonateModal = () => {
    setDonateErr(null);
    setDonateMsg(null);
    setModalTab("donate");
    // H-26: Let the `modalOpen` effect handle fetching personal pool data with an AbortController.
    setModalOpen(true);
  };

  const visiblePoolCount = isGatedBoard
    ? CATEGORY_INSTANCES.length
    : CATEGORY_INSTANCES.filter((c) => !isPrivateHeadlineBoard(c.categoryKey)).length;
  const vaultAccountForLink =
    pool?.solanaVaultAta || pool?.solanaSplitterVaultAta || pool?.solanaSplitterPda || null;

  return (
    <>
      <span className="pagetop" style={{ color: "white" }}>
        <button
          type="button"
          className="tn-pool-trigger"
          onClick={openDonateModal}
          style={{ fontWeight: 700 }}
          title={`${boardTitle} Prize Pool (${fmtMicroUsdc(totalMicro)} USDC · ${dailyPct}%/day → Top ${topN}). Click to donate.`}
          aria-label={`${boardTitle} Prize Pool $${minimalDisplay} USDC. Click to donate.`}
        >
          (
          <span
            aria-hidden
            style={{
              fontSize: "0.76em",
              lineHeight: 1,
              verticalAlign: "0.06em",
              marginRight: "-1px",
            }}
          >
            💲
          </span>
          {minimalDisplay} ) +
        </button>
      </span>

      {modalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${boardTitle} Prize Pool`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 10000,
              backgroundColor: "rgba(0, 0, 0, 0.48)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: "460px",
                maxHeight: "90vh",
                overflowY: "auto",
                backgroundColor: "#f6f6ef",
                border: "1px solid #d5d5ca",
                borderRadius: "4px",
                boxShadow: "0 12px 32px rgba(0, 0, 0, 0.28)",
                padding: "14px 16px",
                fontFamily: "Verdana, Geneva, sans-serif",
                fontSize: "11px",
                color: "#222",
                textAlign: "left",
                boxSizing: "border-box",
              }}
            >
              {/* Modal header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "10px",
                  paddingBottom: "8px",
                  borderBottom: "1px solid #e0e0d4",
                }}
              >
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "#111" }}>
                    {boardTitle} Prize Pool{" "}
                    <span style={{ color: "#0d7a4f" }}>( ${minimalDisplay} USDC )</span>
                  </div>
                  <div style={{ fontSize: "10px", color: "#666", marginTop: "3px" }}>
                    <strong>{dailyPct}%/day</strong> ({fmtMicroUsdc(dailyMicro)}/day) split equally across{" "}
                    <strong>Top {topN}</strong> contributors · {poolPctLabel} pool / {feePctLabel} fee
                    {pool?.solanaSplitterPda && vaultAccountForLink ? (
                      <>
                        {" · "}
                        <a
                          href={`https://solscan.io/account/${encodeURIComponent(vaultAccountForLink)}`}
                          target="_blank"
                          rel="noreferrer noopener"
                          title={`Trustless Solana Multi-Splitter Reserve Vault for ${boardTitle}`}
                          style={{
                            color: "#0d7a4f",
                            fontWeight: 700,
                            textDecoration: "underline",
                            whiteSpace: "nowrap",
                          }}
                        >
                          🔒 On-Chain Vault ↗
                        </a>
                      </>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close prize pool popup"
                  style={{
                    background: "transparent",
                    border: "none",
                    fontSize: "16px",
                    lineHeight: 1,
                    color: "#666",
                    cursor: "pointer",
                    padding: "2px 4px",
                  }}
                >
                  ×
                </button>
              </div>

              {/* Compact tabs */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  marginTop: "10px",
                  marginBottom: "10px",
                }}
              >
                <div style={{ display: "inline-flex", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={() => setModalTab("donate")}
                    style={{
                      fontSize: "11px",
                      padding: "4px 10px",
                      cursor: "pointer",
                      fontWeight: modalTab === "donate" ? 700 : 400,
                      backgroundColor: modalTab === "donate" ? "#111" : "#fff",
                      color: modalTab === "donate" ? "#fff" : "#333",
                      border: "1px solid #ccc",
                      borderRadius: "3px",
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    + Donate USDC
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalTab("leaderboard")}
                    style={{
                      fontSize: "11px",
                      padding: "4px 10px",
                      cursor: "pointer",
                      fontWeight: modalTab === "leaderboard" ? 700 : 400,
                      backgroundColor: modalTab === "leaderboard" ? "#111" : "#fff",
                      color: modalTab === "leaderboard" ? "#fff" : "#333",
                      border: "1px solid #ccc",
                      borderRadius: "3px",
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    Top {topN} ({leaderboard.length})
                  </button>
                </div>
                <div style={{ display: "inline-flex", gap: "10px", alignItems: "center" }}>
                  <Link
                    to={`/leaders?board=${encodeURIComponent(categoryKey)}`}
                    onClick={() => setModalOpen(false)}
                    style={{ fontSize: "10px", color: "#053eff", textDecoration: "underline", fontWeight: 600 }}
                  >
                    leaderboard →
                  </Link>
                  <Link
                    to="/pools"
                    onClick={() => setModalOpen(false)}
                    style={{ fontSize: "10px", color: "#555", textDecoration: "underline" }}
                  >
                    all {visiblePoolCount} pools
                  </Link>
                </div>
              </div>

              {/* Donate view */}
              {modalTab === "donate" && (
                <div>
                  {isL1FallbackToLegacy && (
                    <div
                      style={{
                        marginBottom: "10px",
                        padding: "7px 9px",
                        backgroundColor: "#fff4e5",
                        border: "1px solid #f0b949",
                        borderRadius: "3px",
                        fontSize: "10.5px",
                        color: "#5c3b00",
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "6px",
                      }}
                    >
                      <span>
                        <strong>Unified L1 prize pool service is offline</strong> — showing legacy
                        snapshot. Donations are paused until L1 reconnects.
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadPool({ forceFresh: true })}
                        style={{
                          fontSize: "10px",
                          padding: "3px 7px",
                          backgroundColor: "#8a5a00",
                          color: "#fff",
                          border: "none",
                          borderRadius: "3px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Retry L1
                      </button>
                    </div>
                  )}
                  <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
                    {(["solana", "ethereum"] as const).map((chain) => (
                      <button
                        key={chain}
                        type="button"
                        onClick={() => {
                          setDonateChain(chain);
                          setDonateErr(null);
                          setDonateMsg(null);
                        }}
                        style={{
                          flex: 1,
                          fontSize: "11px",
                          padding: "5px 8px",
                          cursor: "pointer",
                          fontWeight: donateChain === chain ? 700 : 400,
                          backgroundColor: donateChain === chain ? "#053eff" : "#fff",
                          color: donateChain === chain ? "#fff" : "#222",
                          border: "1px solid #ccc",
                          borderRadius: "3px",
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        {chain === "solana" ? "USDC (Solana)" : "USDC (Ethereum)"}
                      </button>
                    ))}
                  </div>

                  {/* Direct Connect Wallet bar right inside the prize pool popup */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      backgroundColor: "#fff",
                      border: "1px solid #d5dede",
                      borderRadius: "3px",
                      padding: "6px 8px",
                      marginBottom: "10px",
                      fontSize: "11px",
                    }}
                  >
                    {activeChainAddress ? (
                      <>
                        <span style={{ color: "#0d7a4f", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          ● Wallet: {shortAddr(activeChainAddress)}
                        </span>
                        <div style={{ display: "inline-flex", gap: "5px", flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={connectBusy}
                            onClick={() => void handleConnectWalletInModal()}
                            style={{
                              fontSize: "10px",
                              padding: "3px 7px",
                              cursor: connectBusy ? "wait" : "pointer",
                              backgroundColor: "#f6f6ef",
                              color: "#222",
                              border: "1px solid #bbb",
                              borderRadius: "3px",
                              fontWeight: 600,
                              fontFamily: "Verdana, Geneva, sans-serif",
                            }}
                          >
                            {connectBusy ? "Connecting..." : "Connect Wallet"}
                          </button>
                          {authenticated && (
                            <button
                              type="button"
                              onClick={() =>
                                linkWallet(donateChain === "solana" ? "solana-only" : "ethereum-only")
                              }
                              style={{
                                fontSize: "10px",
                                padding: "3px 7px",
                                cursor: "pointer",
                                backgroundColor: "#fff",
                                color: "#053eff",
                                border: "1px solid #b8c7ff",
                                borderRadius: "3px",
                                fontWeight: 600,
                                fontFamily: "Verdana, Geneva, sans-serif",
                              }}
                            >
                              + Link
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <span style={{ color: "#555", fontSize: "10px" }}>
                          No {donateChain === "solana" ? "Solana" : "Ethereum"} wallet connected
                        </span>
                        <button
                          type="button"
                          disabled={connectBusy}
                          onClick={() => void handleConnectWalletInModal()}
                          style={{
                            fontSize: "11px",
                            padding: "4px 10px",
                            cursor: connectBusy ? "wait" : "pointer",
                            backgroundColor: "#111",
                            color: "#fff",
                            border: "none",
                            borderRadius: "3px",
                            fontWeight: 700,
                            fontFamily: "Verdana, Geneva, sans-serif",
                            flexShrink: 0,
                          }}
                        >
                          {connectBusy
                            ? "Connecting..."
                            : `Connect ${donateChain === "solana" ? "Solana" : "Ethereum"} Wallet`}
                        </button>
                      </>
                    )}
                  </div>

                  {/* Amount input + quick presets */}
                  <div style={{ marginBottom: "8px" }}>
                    <label
                      htmlFor="tn-pool-donate-amount"
                      style={{ display: "block", fontSize: "10px", color: "#555", marginBottom: "4px" }}
                    >
                      Donation amount (USDC)
                    </label>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <input
                        ref={amountInputRef}
                        id="tn-pool-donate-amount"
                        type="text"
                        inputMode="decimal"
                        value={donateAmount}
                        onChange={(e) => setDonateAmount(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !donateBusy && data && !isL1FallbackToLegacy) {
                            e.preventDefault();
                            void handleWalletDonate();
                          }
                        }}
                        placeholder="1,000"
                        style={{
                          flex: "1 1 120px",
                          minWidth: "100px",
                          padding: "6px 8px",
                          fontSize: "13px",
                          fontWeight: 700,
                          border: "1px solid #bbb",
                          borderRadius: "3px",
                          backgroundColor: "#fff",
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      />
                      {["1,000", "25,000", "100,000"].map((preset) => {
                        const active =
                          donateAmount.replace(/[$,\s]/g, "") === preset.replace(/[$,\s]/g, "");
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDonateAmount(preset)}
                            style={{
                              fontSize: "11px",
                              padding: "5px 7px",
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                              backgroundColor: active ? "#e6f5ee" : "#fff",
                              border: active ? "1px solid #0d7a4f" : "1px solid #ccc",
                              borderRadius: "3px",
                              fontWeight: active ? 700 : 400,
                              fontFamily: "Verdana, Geneva, sans-serif",
                            }}
                          >
                            ${preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {previewPoolMicro !== null && previewFeeMicro !== null && (
                    <div
                      style={{
                        fontSize: "10px",
                        color: "#555",
                        backgroundColor: "#fff",
                        border: "1px solid #e4e4da",
                        borderRadius: "3px",
                        padding: "6px 8px",
                        marginBottom: "10px",
                      }}
                    >
                      <strong>{poolPctLabel} ({fmtMicroUsdc(previewPoolMicro)})</strong> → {boardTitle} Prize Pool reserve ·{" "}
                      <strong>{feePctLabel} ({fmtMicroUsdc(previewFeeMicro)})</strong> → TopNews protocol fee
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={donateBusy || !data || isL1FallbackToLegacy}
                    onClick={() => void handleWalletDonate()}
                    style={{
                      width: "100%",
                      backgroundColor: "#0d7a4f",
                      color: "#fff",
                      border: "none",
                      borderRadius: "3px",
                      padding: "8px 12px",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: isL1FallbackToLegacy
                        ? "not-allowed"
                        : donateBusy || !data
                          ? "wait"
                          : "pointer",
                      opacity: isL1FallbackToLegacy ? 0.6 : 1,
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    {!data
                      ? "Loading pool..."
                      : isL1FallbackToLegacy
                        ? "Donations Paused (L1 Offline)"
                        : donateBusy
                          ? "Processing..."
                          : `Donate $${donateAmount || "0"} ${donateChain === "solana" ? "USDC (Solana)" : "USDC (Ethereum)"}`}
                  </button>

                  {donateMsg && (
                    <div style={{ marginTop: "8px", color: "#0d7a4f", fontWeight: 600, lineHeight: 1.4 }}>
                      {donateMsg}
                    </div>
                  )}
                  {donateErr && (
                    <div style={{ marginTop: "8px", color: "#c00", fontWeight: 600, lineHeight: 1.4 }}>
                      {donateErr}
                    </div>
                  )}

                  <div style={{ marginTop: "8px", fontSize: "10px", color: "#666", lineHeight: 1.4 }}>
                    All USDC contributions are final, non-refundable, and <strong>not</strong>{" "}
                    tax-deductible charitable donations (Unstoppable Code LLC is a for-profit
                    Wyoming LLC).{" "}
                    <Link
                      to="/terms#prize-pools"
                      onClick={() => setModalOpen(false)}
                      style={{ color: "#053eff", textDecoration: "underline" }}
                    >
                      Prize Pool Rules &amp; Terms
                    </Link>
                    .
                  </div>

                  {/* Optional manual transfer / tx hash verification */}
                  {reserveAddr && (
                    <div style={{ marginTop: "10px", borderTop: "1px solid #e0e0d4", paddingTop: "8px" }}>
                      <button
                        type="button"
                        onClick={() => setShowManualVerify((v) => !v)}
                        style={{
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          fontSize: "10px",
                          color: "#555",
                          textDecoration: "underline",
                          cursor: "pointer",
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        {showManualVerify ? "Hide manual transfer / tx verify" : "Send manually or verify existing tx hash"}
                      </button>

                      {showManualVerify && (
                        <div
                          style={{
                            marginTop: "6px",
                            backgroundColor: "#fff",
                            border: "1px solid #ddd",
                            borderRadius: "3px",
                            padding: "7px 8px",
                            fontSize: "10px",
                          }}
                        >
                          <div style={{ marginBottom: "6px", wordBreak: "break-all" }}>
                            <strong>{donateChain === "solana" ? "Solana" : "Ethereum"} Reserve:</strong>{" "}
                            <code>{reserveAddr}</code>{" "}
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(reserveAddr);
                                setCopiedAddr(true);
                                if (copiedAddrTimerRef.current !== null) {
                                  window.clearTimeout(copiedAddrTimerRef.current);
                                }
                                copiedAddrTimerRef.current = window.setTimeout(() => {
                                  copiedAddrTimerRef.current = null;
                                  setCopiedAddr(false);
                                }, 1800);
                              }}
                              style={{ fontSize: "10px", padding: "1px 5px", cursor: "pointer" }}
                            >
                              {copiedAddr ? "Copied!" : "Copy"}
                            </button>
                          </div>
                          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                            <input
                              type="text"
                              value={manualTxHash}
                              onChange={(e) => setManualTxHash(e.target.value)}
                              placeholder={
                                donateChain === "solana"
                                  ? "Paste Solana tx signature..."
                                  : "Paste 0x Ethereum tx hash..."
                              }
                              style={{ flex: 1, fontSize: "11px", padding: "4px 6px" }}
                            />
                            <button
                              type="button"
                              disabled={donateBusy || !manualTxHash.trim() || isL1FallbackToLegacy}
                              onClick={() => {
                                setDonateErr(null);
                                setDonateMsg(null);
                                setDonateBusy(true);
                                void verifyDonation(donateChain, manualTxHash)
                                  .catch((err) =>
                                    setDonateErr(err instanceof Error ? err.message : "Verification failed."),
                                  )
                                  .finally(() => setDonateBusy(false));
                              }}
                              style={{ fontSize: "11px", padding: "4px 9px", cursor: "pointer" }}
                            >
                              Verify Tx
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {recentDonations.length > 0 && (
                    <div
                      style={{
                        marginTop: "10px",
                        borderTop: "1px solid #e0e0d4",
                        paddingTop: "6px",
                        fontSize: "10px",
                        color: "#666",
                      }}
                    >
                      <strong>Recent donations:</strong>{" "}
                      {recentDonations.slice(0, 4).map((d, i) => (
                        <span key={d.id}>
                          {i > 0 ? " · " : ""}+{fmtMicroUsdc(d.poolMicroUsdc)} ({d.chain === "solana" ? "SOL" : "ETH"})
                          {d.donorUsername ? ` by ${d.donorUsername}` : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Top 30 Leaderboard view */}
              {modalTab === "leaderboard" && (
                <div>
                  <div style={{ fontSize: "10px", color: "#555", marginBottom: "8px" }}>
                    <strong>{fmtMicroUsdc(perSlotMicro)}/day</strong> per slot · paid 3:00 AM EST / Midnight PST ·{" "}
                    {pool && totalMicro < safeBigInt(pool.minActivationMicroUsdc, 1_000_000n)
                      ? `activates at $1.00 USDC (${fmtMicroUsdc(totalMicro)} / $1.00)`
                      : `${leaderboard.length}/${topN} slots filled`}
                  </div>

                  {leaderboard.length === 0 ? (
                    <div style={{ color: "#777", padding: "10px 0" }}>
                      No contributors ranked today on {boardTitle} yet — submit a headline or post a comment to claim #1.
                    </div>
                  ) : (
                    <div style={{ maxHeight: "240px", overflowY: "auto", backgroundColor: "#fff", border: "1px solid #e0e0d4", borderRadius: "3px" }}>
                      <table cellPadding={5} cellSpacing={0} style={{ width: "100%", fontSize: "11px", borderCollapse: "collapse" }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid #ddd", textAlign: "left", color: "#666", fontSize: "10px" }}>
                            <th>#</th>
                            <th>Contributor</th>
                            <th style={{ textAlign: "right" }}>Score</th>
                            <th style={{ textAlign: "right" }}>Est. Daily</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaderboard.map((row) => (
                            <tr key={row.userId} style={{ borderBottom: "1px solid #f2f2ec" }}>
                              <td style={{ fontWeight: 700, color: "#555" }}>{row.rank}</td>
                              <td>
                                <Link
                                  to={`/user/${encodeURIComponent(row.username)}`}
                                  onClick={() => setModalOpen(false)}
                                  style={{ color: "#000", fontWeight: 600 }}
                                >
                                  {row.username}
                                </Link>
                                <Og69Badge verified={row.og69Verified} />{" "}
                                <span style={{ fontSize: "10px", color: "#828282" }}>
                                  ({row.postCount ? `${row.postCount}p · ` : ""}{row.commentCount}c)
                                </span>
                              </td>
                              <td style={{ textAlign: "right" }}>{row.score}</td>
                              <td style={{ textAlign: "right", fontWeight: 700, color: "#0d7a4f" }}>
                                {fmtMicroUsdc(row.projectedDailyMicroUsdc)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div style={{ marginTop: "8px", fontSize: "10px", color: "#666" }}>
                    {me && safeBigInt(me.globalAccruedMicroUsdc, 0n) > 0n ? (
                      <span>
                        You have <strong style={{ color: "#0d7a4f" }}>{fmtMicroUsdc(me.globalAccruedMicroUsdc)} USDC</strong>{" "}
                        accrued —{" "}
                      </span>
                    ) : null}
                    Collect payouts in{" "}
                    <Link
                      to="/profile"
                      onClick={() => setModalOpen(false)}
                      style={{ color: "#053eff", textDecoration: "underline", fontWeight: 600 }}
                    >
                      Profile → Comment Earnings
                    </Link>
                    .
                  </div>

                  {recentDistributions.length > 0 && (
                    <div
                      style={{
                        marginTop: "10px",
                        borderTop: "1px solid #e0e0d4",
                        paddingTop: "8px",
                        fontSize: "10px",
                        color: "#555",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setShowTallyProofs((v) => !v)}
                        style={{
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          fontSize: "10.5px",
                          fontWeight: 700,
                          color: "#222",
                          cursor: "pointer",
                          textDecoration: "underline",
                          fontFamily: "Verdana, Geneva, sans-serif",
                        }}
                      >
                        {showTallyProofs
                          ? `Hide Recent Payouts & Tally Proofs (${recentDistributions.length})`
                          : `Recent Payouts & Tally Proofs (${recentDistributions.length}) ▸`}
                      </button>

                      {showTallyProofs && (
                        <div
                          style={{
                            marginTop: "6px",
                            backgroundColor: "#fff",
                            border: "1px solid #e0e0d4",
                            borderRadius: "3px",
                            padding: "6px 8px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                            maxHeight: "170px",
                            overflowY: "auto",
                          }}
                        >
                          {recentDistributions.slice(0, 8).map((dist) => {
                            const payoutHref = safeSolscanTxHref(dist.solanaTxSig);
                            const tallyHref = safeSolscanTxHref(dist.tallyTxSignature);
                            const receiptArweaveHref = safeArweaveUrl(dist.tallyReceiptCid, null);
                            return (
                              <div
                                key={dist.id}
                                style={{
                                  borderBottom: "1px solid #f2f2ec",
                                  paddingBottom: "5px",
                                  lineHeight: 1.45,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: "8px",
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <span>
                                    <strong>{dist.epochDate}</strong> ·{" "}
                                    <span style={{ color: "#0d7a4f", fontWeight: 700 }}>
                                      {fmtMicroUsdc(dist.distributedMicroUsdc)} USDC
                                    </span>{" "}
                                    ({dist.recipientCount}{" "}
                                    {dist.recipientCount === 1 ? "winner" : "winners"})
                                  </span>
                                  <span style={{ display: "inline-flex", gap: "7px", flexWrap: "wrap" }}>
                                    {payoutHref && (
                                      <a
                                        href={payoutHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                          color: "#053eff",
                                          textDecoration: "underline",
                                          fontWeight: 600,
                                        }}
                                      >
                                        Payout Tx ↗
                                      </a>
                                    )}
                                    {tallyHref && (
                                      <a
                                        href={tallyHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                          color: "#0d7a4f",
                                          textDecoration: "underline",
                                          fontWeight: 600,
                                        }}
                                      >
                                        Tally Tx ↗
                                      </a>
                                    )}
                                    {receiptArweaveHref && (
                                      <a
                                        href={receiptArweaveHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{
                                          color: "#053eff",
                                          textDecoration: "underline",
                                          fontWeight: 600,
                                        }}
                                      >
                                        Receipt DA ↗
                                      </a>
                                    )}
                                  </span>
                                </div>
                                {(dist.dailyVoteRoot || (dist.tallyReceiptCid && !receiptArweaveHref)) && (
                                  <div
                                    style={{
                                      marginTop: "2px",
                                      fontSize: "9.5px",
                                      color: "#666",
                                      display: "flex",
                                      flexWrap: "wrap",
                                      gap: "8px",
                                    }}
                                  >
                                    {dist.dailyVoteRoot && (
                                      <span title={dist.dailyVoteRoot}>
                                        vote root: <code>{truncateRoot(dist.dailyVoteRoot, 8, 6)}</code>
                                      </span>
                                    )}
                                    {dist.tallyReceiptCid && !receiptArweaveHref && (
                                      <span title={dist.tallyReceiptCid}>
                                        receipt CID: <code>{truncateRoot(dist.tallyReceiptCid, 10, 6)}</code>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export default BoardPrizePoolBar;
