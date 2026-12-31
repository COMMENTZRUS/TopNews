import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { usePrivy, useViewerSession, useWallets, type WalletLike } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError, isAbortError } from "../../lib/apiClient";
import {
  cpMoneyFetch,
  isUnifiedL1MoneyEnabled,
  microUsdcStringToNumber,
  type L1RawWalletsMeResponse,
} from "../../lib/commentProtocol/l1Money";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import { safeBigInt } from "../../lib/pohClient";
import {
  confirmSolanaSignatureHttp,
  connectInjectedSolanaProvider,
  getInjectedSolanaProvider,
  getSolanaConnectionConfig,
  getSolanaRpcEndpoint,
} from "../../lib/solanaRpc";
import {
  getAllowedSplitterProgramIds,
  validateSplitterClaimTransaction,
} from "../../lib/solanaSplitterValidation";
import {
  fmtMicroUsdc,
  formatMicroUsdcForInput,
  formatUsdc,
  formatUsdcTruncated,
  parseUsdcMicro,
  shortAddress,
} from "../../lib/usdcFormat";
import {
  CANONICAL_ETHEREUM_USDC_CONTRACT,
  CANONICAL_SOLANA_USDC_MINT,
  createSplUsdcInstructionBuilders,
  getLinkedWalletAddressesForChain,
  isWalletAddressLinkedForChain,
  selectAllSolanaWallets,
  selectSolanaWallet,
  sendEthereumUsdcTransfer,
  txExplorerHref,
} from "../../lib/usdcTransfers";
import { collectLinkedWallets } from "../../lib/walletNormalize";
import {
  ReputationSnapshotBanner,
  safeSolscanTxHref,
} from "../reputation/ReputationSnapshotBanner";

type WalletBucket = "comment_earnings" | "reputation" | "tip_jar";
type FundableWallet = "reputation" | "tip_jar";
type UsdcChain = "solana" | "ethereum";
type MoneyDataSource = "l1" | "legacy";

interface WalletConfig {
  solanaTreasury: string | null;
  ethereumTreasury: string | null;
  revenueSolanaTreasury?: string | null;
  revenueEthereumTreasury?: string | null;
  solanaUsdcMint: string;
  ethereumUsdcContract: string;
  cardEnabled: boolean;
  cardOnrampUrl: string | null;
}

interface LedgerEntry {
  id: string;
  wallet: string;
  kind: string;
  amountUsdc: number;
  chain?: string | null;
  txHash?: string | null;
  counterpartyUsername?: string | null;
  note?: string | null;
  createdAt: string;
  isLegacy?: boolean;
}

interface WithdrawalEntry {
  id: string;
  amountUsdc: number;
  chain: string;
  destinationAddress: string;
  status: string;
  payoutTxHash?: string | null;
  createdAt: string;
  isLegacy?: boolean;
}

async function validateWithdrawDestination(
  chain: UsdcChain,
  rawAddress: string,
): Promise<string | null> {
  const addr = rawAddress.trim();
  if (!addr) {
    return "Enter your destination USDC wallet address.";
  }
  if (chain === "ethereum") {
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
      return "Enter a valid Ethereum address (0x followed by 40 hex characters).";
    }
    return null;
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
    return "Enter a valid Solana wallet address (base58 public key, 32–44 characters).";
  }
  try {
    const { PublicKey } = await import("@solana/web3.js");
    const pk = new PublicKey(addr);
    if (pk.toBytes().length !== 32) {
      return "Enter a valid Solana wallet address.";
    }
    return null;
  } catch {
    return "Enter a valid Solana wallet address (invalid base58 public key).";
  }
}

interface PreparedSplitterClaim {
  enabled?: boolean;
  serializedTxBase64?: string | null;
  claimablePools?: Array<{
    categoryKey?: string;
    topicKey?: string;
    splitterPda: string;
    availableMicroUsdc?: string;
  }>;
}

interface PendingSplitterConfirmation {
  txSignature: string;
  walletAddress: string;
  splitterPdas: string[];
  splitterPath: string;
  errorMessage: string;
}

interface PartialSplitterClaimSummary {
  claimedUsdc: number;
  poolCount: number;
  walletsClaimed: string[];
}

class SplitterConfirmError extends Error {
  readonly pending: PendingSplitterConfirmation;
  readonly partialClaim?: PartialSplitterClaimSummary;

  constructor(
    message: string,
    pending: Omit<PendingSplitterConfirmation, "errorMessage">,
    partialClaim?: PartialSplitterClaimSummary,
  ) {
    super(message);
    this.name = "SplitterConfirmError";
    this.pending = { ...pending, errorMessage: message };
    this.partialClaim = partialClaim;
  }
}

class PartialSplitterClaimError extends Error {
  readonly partialClaim: PartialSplitterClaimSummary;

  constructor(message: string, partialClaim: PartialSplitterClaimSummary) {
    super(message);
    this.name = "PartialSplitterClaimError";
    this.partialClaim = partialClaim;
  }
}

interface ClaimableSplitterWalletInfo {
  walletAddress: string;
  poolCount: number;
  availableMicroUsdc: bigint;
}

async function fetchPreparedSplitterClaim(input: {
  token: string;
  poolFetcher: typeof apiFetch;
  splitterPath: string;
  solAddr: string;
  signal?: AbortSignal;
}): Promise<PreparedSplitterClaim | null> {
  if (!input.solAddr) return null;
  const prepRes = await input
    .poolFetcher(`${input.splitterPath}?wallet=${encodeURIComponent(input.solAddr)}`, {
      token: input.token,
      signal: input.signal,
    })
    .catch(() => null);
  if (!prepRes?.ok) return null;
  return (await prepRes.json().catch(() => null)) as PreparedSplitterClaim | null;
}

async function tryClaimSolanaSplitter(input: {
  token: string;
  poolFetcher: typeof apiFetch;
  splitterPath: string;
  solWallet: WalletLike | null;
  solAddr: string;
  confirmFailureFallback: string;
  preloadedPrep?: PreparedSplitterClaim | null;
}): Promise<
  | { claimed: true; claimedUsdc: number; poolCount: number; walletAddress: string }
  | { claimed: false }
> {
  if (!input.solAddr || typeof window === "undefined") {
    return { claimed: false };
  }
  const prep =
    input.preloadedPrep !== undefined
      ? input.preloadedPrep
      : await fetchPreparedSplitterClaim({
          token: input.token,
          poolFetcher: input.poolFetcher,
          splitterPath: input.splitterPath,
          solAddr: input.solAddr,
        });

  if (!prep?.enabled || !prep.serializedTxBase64 || !prep.claimablePools?.length) {
    return { claimed: false };
  }

  const { Connection, Transaction } = await import("@solana/web3.js");
  const connection = new Connection(
    getSolanaRpcEndpoint(),
    getSolanaConnectionConfig(input.token),
  );
  const raw = Uint8Array.from(atob(prep.serializedTxBase64), (c) => c.charCodeAt(0));
  const tx = Transaction.from(raw);

  // Strictly validate server-prepared splitter claim tx BEFORE prompting wallet signature (H-1 + M-21).
  validateSplitterClaimTransaction(tx, {
    expectedWallet: input.solAddr,
    allowedSplitterProgramIds: getAllowedSplitterProgramIds(),
    expectedUsdcMint: CANONICAL_SOLANA_USDC_MINT,
    expectedSplitterPdas: prep.claimablePools.map((p) => p.splitterPda),
  });

  const signTx = solanaSignTransactionFromWallet(input.solWallet);

  let sig: string;
  if (signTx) {
    const signed = await signTx(tx);
    sig = await connection.sendRawTransaction(signed.serialize());
  } else {
    const injected = getInjectedSolanaProvider(input.solAddr, input.solWallet?.walletClientType);
    if (!injected?.provider) {
      throw new Error(
        "Connect Phantom, Solflare, Backpack, or your Privy Solana wallet to claim directly from on-chain splitter vaults.",
      );
    }
    const activeAddr =
      injected.provider.publicKey?.toBase58?.() ||
      (await connectInjectedSolanaProvider(injected.provider, false).catch(() => null));
    if (!activeAddr || activeAddr !== input.solAddr) {
      throw new Error(
        `Active ${injected.label} wallet (${activeAddr || "not connected"}) does not match linked Solana wallet ${shortAddress(input.solAddr, 6, 4)}. Switch accounts in ${injected.label} and retry.`,
      );
    }
    if (injected.provider.signAndSendTransaction) {
      const sent = await injected.provider.signAndSendTransaction(tx);
      sig = typeof sent === "string" ? sent : sent.signature;
    } else if (injected.provider.signTransaction) {
      const signed = await injected.provider.signTransaction(tx);
      sig = await connection.sendRawTransaction(signed.serialize());
    } else {
      throw new Error(`Connected ${injected.label} wallet does not support transaction signing.`);
    }
  }

  const splitterPdas = prep.claimablePools.map((p) => p.splitterPda);
  const pendingPayload = {
    txSignature: sig,
    walletAddress: input.solAddr,
    splitterPdas,
    splitterPath: input.splitterPath,
  };

  try {
    await confirmSolanaSignatureHttp(connection, sig, "finalized");
  } catch (confirmErr) {
    const msg =
      confirmErr instanceof Error
        ? confirmErr.message
        : "Timed out waiting for Solana finalization.";
    if (
      msg.startsWith("Solana transaction failed") ||
      msg.startsWith("Insufficient USDC balance")
    ) {
      throw confirmErr;
    }
    throw new SplitterConfirmError(
      `${msg} Your on-chain withdrawal may still finalize — inspect on Solscan or retry confirmation below.`,
      pendingPayload,
    );
  }

  let confRes: Response;
  try {
    confRes = await input.poolFetcher(input.splitterPath, {
      method: "POST",
      token: input.token,
      json: {
        txSignature: sig,
        walletAddress: input.solAddr,
        splitterPdas,
      },
    });
  } catch (netErr) {
    const msg =
      netErr instanceof Error && netErr.message
        ? netErr.message
        : input.confirmFailureFallback;
    throw new SplitterConfirmError(msg, pendingPayload);
  }

  if (!confRes.ok) {
    const msg = await extractApiError(confRes, input.confirmFailureFallback);
    throw new SplitterConfirmError(msg, pendingPayload);
  }
  const conf = (await confRes.json().catch(() => null)) as {
    claimedMicroUsdc?: string;
  } | null;
  const claimedUsdc = Number(safeBigInt(conf?.claimedMicroUsdc, 0n)) / 1_000_000;
  return {
    claimed: true,
    claimedUsdc,
    poolCount: prep.claimablePools.length,
    walletAddress: input.solAddr,
  };
}

interface WalletsMePayload {
  username: string;
  karma?: number;
  og69Verified?: boolean;
  commentEarningsUsdc: number;
  commentEarningsMicroUsdc?: string;
  reputationUsdc: number;
  tipJarUsdc: number;
  accruedPrizePoolMicroUsdc?: string;
  accruedPrizePoolUsdc?: number;
  accruedPrizePoolCount?: number;
  accruedPrizePoolByRail?: {
    offChainCollectibleMicroUsdc?: string;
    offChainCollectibleUsdc?: number;
    offChainCollectibleCount?: number;
    onChainClaimableMicroUsdc?: string;
    onChainClaimableUsdc?: number;
    onChainClaimableCount?: number;
    pendingSyncMicroUsdc?: string;
    pendingSyncUsdc?: number;
    pendingSyncCount?: number;
  };
  reserveLiquidity?: {
    solanaUsdc: number;
    ethereumUsdc: number;
  };
  humanVerification?: {
    verified: boolean;
    humanityVerified?: boolean;
    humanityConfigured?: boolean;
    commentCount: number;
    freeCommentLimit: number;
    remainingFreeComments: number;
  };
  tipDestination: WalletBucket;
  config: WalletConfig;
  ledger: LedgerEntry[];
  withdrawals: WithdrawalEntry[];
}

function validateCheckoutRedirectUrl(
  rawUrl: string,
  mode: string | undefined,
  configuredOnrampUrl: string | null | undefined,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid credit card checkout URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Checkout URL must use HTTPS.");
  }
  const host = parsed.hostname.toLowerCase();
  const isStripeHost = host === "checkout.stripe.com" || host.endsWith(".stripe.com");
  let isAllowedOnramp = false;
  if (mode === "onramp" && configuredOnrampUrl) {
    try {
      const allowedOnramp = new URL(configuredOnrampUrl);
      if (
        allowedOnramp.protocol === "https:" &&
        parsed.origin === allowedOnramp.origin &&
        parsed.pathname === allowedOnramp.pathname
      ) {
        isAllowedOnramp = true;
      }
    } catch {
      isAllowedOnramp = false;
    }
  }
  if (!isStripeHost && !isAllowedOnramp) {
    throw new Error("Untrusted credit card checkout redirect host.");
  }
  return parsed.toString();
}

/**
 * M-9: Merge L1 + legacy reputation USDC without double-counting the $100,000 OG69 bonus
 * when both backends already include it (matching `l1Money.ts:358-361`).
 */
export function mergeCombinedReputationUsdc(
  l1ReputationUsdc: number,
  legacyReputationUsdc: number,
  og69Verified?: boolean,
): number {
  const rawCombined = l1ReputationUsdc + legacyReputationUsdc;
  const bothIncludeOg69Bonus =
    l1ReputationUsdc >= 100_000 && legacyReputationUsdc >= 100_000 && og69Verified !== false;
  const merged = bothIncludeOg69Bonus ? rawCombined - 100_000 : rawCombined;
  return Math.round(merged * 1_000_000) / 1_000_000;
}

export const UsdcWalletsPanel: React.FC<{ karma?: number; og69Verified?: boolean }> = ({
  karma,
  og69Verified,
}) => {
  const location = useLocation();
  const { authenticated, user, login, linkWallet, getAccessToken } = usePrivy();
  const { username } = useViewerSession();
  const { wallets } = useWallets();

  const [data, setData] = useState<WalletsMePayload | null>(null);
  const [dataSource, setDataSource] = useState<MoneyDataSource>(() =>
    isUnifiedL1MoneyEnabled() ? "l1" : "legacy",
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingDest, setSavingDest] = useState(false);
  const [destSavedMsg, setDestSavedMsg] = useState<string | null>(null);
  const [destError, setDestError] = useState<string | null>(null);

  // Funding panel state
  const [fundingWallet, setFundingWallet] = useState<FundableWallet | null>(null);
  const [tipJarTarget, setTipJarTarget] = useState<"l1" | "topnews">("l1");
  const [fundAmount, setFundAmount] = useState<string>("10");
  const [fundChain, setFundChain] = useState<UsdcChain>("solana");
  const [showCardOption, setShowCardOption] = useState(false);
  const [manualTxHash, setManualTxHash] = useState("");
  const [fundBusy, setFundBusy] = useState(false);
  const [fundStatus, setFundStatus] = useState<string | null>(null);
  const [fundError, setFundError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Withdraw panel state (Comment Earnings ONLY)
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawChain, setWithdrawChain] = useState<UsdcChain>("solana");
  const [withdrawAddress, setWithdrawAddress] = useState("");
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);

  // Collapsible ledger & prize pool collection
  const [showHistory, setShowHistory] = useState(false);
  const [collectBusy, setCollectBusy] = useState(false);
  const [collectMsg, setCollectMsg] = useState<string | null>(null);
  const [collectErr, setCollectErr] = useState<string | null>(null);
  const [pendingSplitterConfirm, setPendingSplitterConfirm] =
    useState<PendingSplitterConfirmation | null>(null);
  const [claimableSplitterWallets, setClaimableSplitterWallets] = useState<
    ClaimableSplitterWalletInfo[]
  >([]);

  // Legacy TopNews-API balance (shown ONLY if > $0 so pre-unification funds remain 100% claimable)
  const [legacyData, setLegacyData] = useState<WalletsMePayload | null>(null);
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [legacyMsg, setLegacyMsg] = useState<string | null>(null);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);
  const [pendingLegacySplitterConfirm, setPendingLegacySplitterConfirm] =
    useState<PendingSplitterConfirmation | null>(null);
  const [legacyClaimableSplitterWallets, setLegacyClaimableSplitterWallets] = useState<
    ClaimableSplitterWalletInfo[]
  >([]);
  const [legacyWithdrawAddr, setLegacyWithdrawAddr] = useState("");
  const [legacyWithdrawChain, setLegacyWithdrawChain] = useState<UsdcChain>("solana");

  // All deduplicated linked Solana wallets (linked external -> linked embedded) for multi-wallet splitter claims (M-11, H-9, H-11).
  const allSolanaWalletCandidates = useMemo(() => {
    const out: Array<{ solWallet: WalletLike | null; solAddr: string }> = [];
    const seen = new Set<string>();
    const linkedSolAddrs = getLinkedWalletAddressesForChain(user, wallets, "solana");
    for (const w of selectAllSolanaWallets(wallets, linkedSolAddrs)) {
      const addr = (w.address || w.walletAddress || "").trim();
      if (!addr || seen.has(addr)) continue;
      if (!w.isEmbedded && !isWalletAddressLinkedForChain("solana", addr, linkedSolAddrs)) {
        continue;
      }
      seen.add(addr);
      out.push({ solWallet: w, solAddr: addr });
    }
    for (const linked of collectLinkedWallets(user, wallets)) {
      if (!linked.isLinkedAccount && !linked.isEmbedded) continue;
      if (linked.chainType !== "solana" || !linked.address || seen.has(linked.address)) continue;
      seen.add(linked.address);
      out.push({ solWallet: null, solAddr: linked.address });
    }
    return out;
  }, [user, wallets]);

  // Honor `?fund=topnews_tip_jar` deep-link from Paid DMs & Story Bounties (H-17).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("fund") === "topnews_tip_jar") {
      setShowWithdraw(false);
      setShowCardOption(false);
      setFundError(null);
      setFundStatus(null);
      setTipJarTarget("topnews");
      setFundingWallet("tip_jar");
    }
  }, [location.search]);

  const destSavedTimerRef = useRef<number | null>(null);
  const copiedAddrTimerRef = useRef<number | null>(null);
  const withdrawInFlightRef = useRef(false);
  const legacyWithdrawInFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      if (destSavedTimerRef.current !== null) {
        window.clearTimeout(destSavedTimerRef.current);
        destSavedTimerRef.current = null;
      }
      if (copiedAddrTimerRef.current !== null) {
        window.clearTimeout(copiedAddrTimerRef.current);
        copiedAddrTimerRef.current = null;
      }
    };
  }, []);

  const loadWallets = useCallback(async (signal?: AbortSignal) => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getAccessToken();
      if (!token || signal?.aborted) {
        if (!signal?.aborted) setLoading(false);
        return;
      }

      if (isUnifiedL1MoneyEnabled()) {
        const [l1Res, legacyRes] = await Promise.all([
          cpMoneyFetch("/api/wallets/me", { token, signal }).catch(() => null),
          apiFetch("/wallets/me", { token, signal }).catch(() => null),
        ]);
        if (signal?.aborted) return;

        const legacyPayload = legacyRes?.ok
          ? ((await legacyRes.json().catch(() => null)) as WalletsMePayload | null)
          : null;
        if (signal?.aborted) return;
        setLegacyData(legacyPayload);

        if (l1Res?.ok) {
          const raw = (await l1Res.json().catch(() => null)) as L1RawWalletsMeResponse | null;
          if (signal?.aborted) return;
          if (raw && raw.config) {
          const accruedMicro = raw.prizePools?.accruedMicroUsdc ?? "0";
          const l1Ledger: LedgerEntry[] = (raw.ledger ?? []).map((row) => ({
            id: row.id,
            wallet: row.wallet,
            kind: row.kind,
            amountUsdc: microUsdcStringToNumber(row.amountMicroUsdc),
            chain: row.chain,
            txHash: row.txHash,
            note: row.note,
            createdAt: row.createdAt,
            isLegacy: false,
          }));
          const legacyLedger: LedgerEntry[] = (legacyPayload?.ledger ?? []).map((row) => ({
            ...row,
            id: `legacy:${row.id}`,
            isLegacy: true,
          }));
          const mergedLedger = [...l1Ledger, ...legacyLedger].sort(
            (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
          );

          const l1Withdrawals: WithdrawalEntry[] = (raw.withdrawals ?? []).map((w) => ({
            id: w.id,
            amountUsdc: microUsdcStringToNumber(w.amountMicroUsdc),
            chain: w.chain,
            destinationAddress: w.destinationAddress,
            status: w.status,
            payoutTxHash: w.payoutTxHash,
            createdAt: w.createdAt,
            isLegacy: false,
          }));
          const legacyWithdrawals: WithdrawalEntry[] = (legacyPayload?.withdrawals ?? []).map(
            (w) => ({
              ...w,
              id: `legacy:${w.id}`,
              isLegacy: true,
            }),
          );
          const mergedWithdrawals = [...l1Withdrawals, ...legacyWithdrawals].sort(
            (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
          );

          const normalized: WalletsMePayload = {
            username: raw.username || legacyPayload?.username || username || "",
            karma: legacyPayload?.karma,
            commentEarningsUsdc: microUsdcStringToNumber(raw.commentEarningsMicroUsdc),
            commentEarningsMicroUsdc: raw.commentEarningsMicroUsdc ?? "0",
            reputationUsdc: mergeCombinedReputationUsdc(
              microUsdcStringToNumber(raw.reputationMicroUsdc),
              legacyPayload?.reputationUsdc ?? 0,
              og69Verified || raw.og69Verified || legacyPayload?.og69Verified
                ? true
                : og69Verified === false
                  ? false
                  : undefined,
            ),
            tipJarUsdc: microUsdcStringToNumber(raw.tipJarMicroUsdc),
            accruedPrizePoolMicroUsdc: accruedMicro,
            accruedPrizePoolUsdc: microUsdcStringToNumber(accruedMicro),
            accruedPrizePoolCount: raw.prizePools?.pools?.length ?? 0,
            humanVerification: legacyPayload?.humanVerification,
            tipDestination: raw.tipDestination || "comment_earnings",
            config: {
              solanaTreasury: raw.config.solanaTreasury,
              ethereumTreasury: raw.config.ethereumTreasury,
              revenueSolanaTreasury:
                raw.config.revenueSolanaTreasury ?? raw.config.solanaTreasury,
              revenueEthereumTreasury:
                raw.config.revenueEthereumTreasury ?? raw.config.ethereumTreasury,
              solanaUsdcMint: raw.config.solanaUsdcMint,
              ethereumUsdcContract: raw.config.ethereumUsdcContract,
              cardEnabled: false,
              cardOnrampUrl: null,
            },
            ledger: mergedLedger,
            withdrawals: mergedWithdrawals,
          };
          setDataSource("l1");
          setData(normalized);
          return;
          }
        }

        if (legacyPayload) {
          setDataSource("legacy");
          setData(legacyPayload);
          return;
        }
        setLoadError(
          l1Res
            ? await extractApiError(l1Res, `Unable to load USDC wallets (${l1Res.status})`)
            : "Unable to load USDC wallets.",
        );
        return;
      }

      const res = await apiFetch("/wallets/me", { token, signal });
      if (signal?.aborted) return;
      if (!res.ok) {
        setLoadError(await extractApiError(res, `Unable to load USDC wallets (${res.status})`));
        return;
      }
      const payload = (await res.json().catch(() => null)) as WalletsMePayload | null;
      if (signal?.aborted) return;
      if (!payload) {
        setLoadError("Unable to load USDC wallets (malformed response).");
        return;
      }
      setDataSource("legacy");
      setData(payload);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setLoadError("Network error loading USDC wallets.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [authenticated, getAccessToken, og69Verified, username]);

  useEffect(() => {
    const controller = new AbortController();
    void loadWallets(controller.signal);
    return () => controller.abort();
  }, [loadWallets, username]);

  const isL1FallbackToLegacy = isUnifiedL1MoneyEnabled() && dataSource === "legacy";
  const effectiveMinWithdrawUsdc = dataSource === "l1" ? (withdrawChain === "ethereum" ? 10 : 1) : 5;
  const isFundingTopNewsTipJar =
    fundingWallet === "tip_jar" && (dataSource === "legacy" || tipJarTarget === "topnews");
  const activeFundingConfig: WalletConfig | null = isFundingTopNewsTipJar
    ? (legacyData?.config ?? (dataSource === "legacy" ? data?.config ?? null : null))
    : (data?.config ?? null);
  const isFundingPausedByL1Outage = isL1FallbackToLegacy && !isFundingTopNewsTipJar;

  const primaryAccruedMicroForProbe = safeBigInt(data?.accruedPrizePoolMicroUsdc, 0n);
  const legacyAccruedMicroForProbe = safeBigInt(legacyData?.accruedPrizePoolMicroUsdc, 0n);

  // Probe claimable on-chain splitter balances across ALL linked Solana wallets (M-11)
  // so users can see exactly which linked wallet holds claimable shares.
  useEffect(() => {
    if (!authenticated || allSolanaWalletCandidates.length === 0) {
      setClaimableSplitterWallets([]);
      setLegacyClaimableSplitterWallets([]);
      return;
    }
    const shouldCheckPrimary = primaryAccruedMicroForProbe >= 10_000n;
    const shouldCheckLegacy =
      dataSource === "l1" && legacyAccruedMicroForProbe >= 10_000n;
    if (!shouldCheckPrimary && !shouldCheckLegacy) {
      setClaimableSplitterWallets([]);
      setLegacyClaimableSplitterWallets([]);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;

        const scanRail = async (
          poolFetcher: typeof apiFetch,
          splitterPath: string,
        ): Promise<ClaimableSplitterWalletInfo[]> => {
          const results = await Promise.all(
            allSolanaWalletCandidates.map(async ({ solAddr }) => {
              const prep = await fetchPreparedSplitterClaim({
                token,
                poolFetcher,
                splitterPath,
                solAddr,
                signal: controller.signal,
              });
              if (!prep?.enabled || !prep.serializedTxBase64 || !prep.claimablePools?.length) {
                return null;
              }
              const avail = prep.claimablePools.reduce(
                (sum, p) => sum + safeBigInt(p.availableMicroUsdc, 0n),
                0n,
              );
              return {
                walletAddress: solAddr,
                poolCount: prep.claimablePools.length,
                availableMicroUsdc: avail,
              };
            }),
          );
          return results.filter((r): r is ClaimableSplitterWalletInfo => Boolean(r));
        };

        const [primaryHits, legacyHits] = await Promise.all([
          shouldCheckPrimary
            ? scanRail(
                dataSource === "l1" ? cpMoneyFetch : apiFetch,
                dataSource === "l1" ? "/api/pools/claim/splitter" : "/pools/claim/splitter",
              )
            : Promise.resolve([]),
          shouldCheckLegacy
            ? scanRail(apiFetch, "/pools/claim/splitter")
            : Promise.resolve([]),
        ]);
        if (!controller.signal.aborted) {
          setClaimableSplitterWallets(primaryHits);
          setLegacyClaimableSplitterWallets(legacyHits);
        }
      } catch {
        /* non-blocking */
      }
    })();
    return () => controller.abort();
  }, [
    authenticated,
    allSolanaWalletCandidates,
    dataSource,
    primaryAccruedMicroForProbe,
    legacyAccruedMicroForProbe,
    getAccessToken,
  ]);

  // Auto-confirm Stripe Checkout return if `?stripe_session_id=...` is in URL
  useEffect(() => {
    if (!authenticated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("stripe_session_id");
    if (!sessionId) return;

    const controller = new AbortController();
    const stripSessionParam = () => {
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.delete("stripe_session_id");
      const cleanUrl = `${window.location.pathname}${nextParams.toString() ? `?${nextParams.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", cleanUrl);
    };

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const res = await apiFetch("/wallets/me/fund/card-confirm", {
          method: "POST",
          token,
          json: { sessionId },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (res.ok) {
          const result = (await res.json().catch(() => null)) as {
            creditedUsdc?: number;
            wallet?: string;
          } | null;
          if (controller.signal.aborted) return;
          setFundError(null);
          setFundStatus(
            `Credited ${formatUsdc(result?.creditedUsdc ?? 0)} USDC to your ${
              result?.wallet === "reputation" ? "Reputation Wallet" : "Tip Jar"
            }.`,
          );
          stripSessionParam();
          await loadWallets(controller.signal);
        } else {
          setFundError(await extractApiError(res, `Card payment confirmation failed (${res.status}).`));
          if (res.status >= 400 && res.status < 500) {
            stripSessionParam();
          }
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setFundError("Network error confirming card payment. Refresh to retry.");
      }
    })();

    return () => controller.abort();
  }, [authenticated, getAccessToken, loadWallets]);

  const handleTipDestinationChange = async (next: WalletBucket) => {
    if (isL1FallbackToLegacy) {
      setDestError("Unified L1 wallet service is offline. Retry to reconnect before changing settings.");
      return;
    }
    setSavingDest(true);
    setDestSavedMsg(null);
    setDestError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res =
        dataSource === "l1"
          ? await cpMoneyFetch("/api/wallets/me/tip-destination", {
              method: "PUT",
              token,
              json: { tipDestination: next },
            })
          : await apiFetch("/wallets/me/tip-destination", {
              method: "PUT",
              token,
              json: { tipDestination: next },
            });
      if (!res.ok) {
        setDestError(await extractApiError(res, `Could not save tip destination (${res.status})`));
        return;
      }
      // M-20: Mirror tip-destination change to TopNews-API in L1 mode so Paid DMs & Story Bounties stay in sync.
      let mirrorFailed = false;
      if (dataSource === "l1") {
        try {
          const mirrorRes = await apiFetch("/wallets/me/tip-destination", {
            method: "PUT",
            token,
            json: { tipDestination: next },
          });
          if (!mirrorRes.ok) {
            mirrorFailed = true;
          }
        } catch {
          mirrorFailed = true;
        }
      }
      setData((prev) => (prev ? { ...prev, tipDestination: next } : prev));
      if (mirrorFailed) {
        setDestError(
          "Saved for L1 comment tips, but failed to sync Paid DMs & Story Bounties setting to TopNews-API. Retry to keep both in sync.",
        );
      } else {
        setDestSavedMsg("Saved");
        if (destSavedTimerRef.current !== null) {
          window.clearTimeout(destSavedTimerRef.current);
        }
        destSavedTimerRef.current = window.setTimeout(() => {
          destSavedTimerRef.current = null;
          setDestSavedMsg(null);
        }, 2000);
      }
    } catch {
      setDestError("Network error saving tip destination.");
    } finally {
      setSavingDest(false);
    }
  };

  const verifyCryptoDeposit = async (
    wallet: FundableWallet,
    chain: UsdcChain,
    txHash: string,
    routeToTopNewsTipJar = false,
  ) => {
    const useTopNewsApi = dataSource === "legacy" || (wallet === "tip_jar" && routeToTopNewsTipJar);
    if (isL1FallbackToLegacy && !useTopNewsApi) {
      throw new Error(
        "Unified L1 wallet service is temporarily offline. Retry to reconnect before verifying deposits.",
      );
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const res = useTopNewsApi
      ? await apiFetch("/wallets/me/fund/crypto", {
          method: "POST",
          token,
          json: { wallet, chain, txHash: txHash.trim() },
        })
      : await cpMoneyFetch("/api/wallets/me/fund/crypto", {
          method: "POST",
          token,
          json: { wallet, chain, txHash: txHash.trim() },
        });
    if (!res.ok) {
      throw new Error(await extractApiError(res, `Verification failed (${res.status})`));
    }
    const payload = (await res.json().catch(() => null)) as {
      creditedUsdc?: number;
      creditedMicroUsdc?: string;
    } | null;
    const creditedDollars =
      typeof payload?.creditedUsdc === "number"
        ? payload.creditedUsdc
        : microUsdcStringToNumber(payload?.creditedMicroUsdc);
    const destLabel =
      wallet === "reputation"
        ? "Reputation Wallet"
        : useTopNewsApi
          ? "TopNews Tip Jar (Paid DMs & Story Bounties)"
          : "Unified L1 Tip Jar (1-click comment tips)";
    setFundStatus(`Verified & credited ${formatUsdc(creditedDollars)} USDC to your ${destLabel}.`);
    setManualTxHash("");
    await loadWallets();
  };

  const handleSendUsdcFromWallet = async () => {
    if (!fundingWallet || !data || fundBusy) return;
    if (isFundingPausedByL1Outage) {
      setFundError(
        "Unified L1 wallet service is temporarily offline — funding is paused so deposits are never sent to a stale treasury. Click Retry above once L1 is back.",
      );
      return;
    }
    if (!activeFundingConfig) {
      setFundError(
        isFundingTopNewsTipJar
          ? "TopNews Tip Jar treasury configuration is unavailable right now. Please retry."
          : "USDC treasury configuration is unavailable right now.",
      );
      return;
    }
    setFundError(null);
    setFundStatus(null);

    const microUsdc = parseUsdcMicro(fundAmount);
    if (!microUsdc) {
      setFundError("Enter a valid USDC amount (minimum $0.01, up to 6 decimals).");
      return;
    }

    setFundBusy(true);
    try {
      if (fundChain === "solana") {
        // Reputation purchases go 100% to Revenue wallet; Tip Jar goes to the chosen L1 or TopNews treasury.
        const treasury =
          fundingWallet === "reputation"
            ? activeFundingConfig.revenueSolanaTreasury || activeFundingConfig.solanaTreasury
            : activeFundingConfig.solanaTreasury;
        if (!treasury) {
          throw new Error("Solana USDC treasury address is not configured yet.");
        }
        if (activeFundingConfig.solanaUsdcMint !== CANONICAL_SOLANA_USDC_MINT) {
          throw new Error("Invalid Solana USDC mint configured on server.");
        }
        const linkedSolAddrs = getLinkedWalletAddressesForChain(user, wallets, "solana");
        const solWallet = selectSolanaWallet(wallets, linkedSolAddrs);
        const fromAddress = solWallet?.address || solWallet?.walletAddress;
        const signTx = solanaSignTransactionFromWallet(solWallet);
        if (!fromAddress || !signTx || linkedSolAddrs.length === 0) {
          linkWallet("solana-only");
          throw new Error("Connect or link a Solana wallet to send USDC.");
        }
        if (!isWalletAddressLinkedForChain("solana", fromAddress, linkedSolAddrs)) {
          throw new Error(
            `Active Solana wallet (${shortAddress(fromAddress, 6, 4)}) is not linked to your account. Switch to a linked Solana wallet (${linkedSolAddrs.map((a) => shortAddress(a, 6, 4)).join(", ")}) or link this wallet first before sending USDC.`,
          );
        }

        const rpcToken = await getAccessToken().catch(() => null);
        // M-11: TopNews-API's `/wallets/solana-rpc` proxy strictly requires Bearer auth for
        // `sendTransaction`; fail before asking the user to sign if the session token is missing.
        const usingDefaultRpcProxy = !(import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim();
        if (usingDefaultRpcProxy && !rpcToken) {
          login();
          throw new Error("Session expired. Please sign in again before sending Solana USDC.");
        }
        const { Connection, Transaction } = await import("@solana/web3.js");
        const { PublicKey, fromPk, findAta, makeCreateAtaIx, makeTransferIx } =
          await createSplUsdcInstructionBuilders(fromAddress);
        const connection = new Connection(
          getSolanaRpcEndpoint(),
          getSolanaConnectionConfig(rpcToken),
        );
        const toPk = new PublicKey(treasury);
        const toAta = findAta(toPk);

        const tx = new Transaction();
        tx.add(makeCreateAtaIx(toAta, toPk), makeTransferIx(toAta, microUsdc));
        const { blockhash } = await connection.getLatestBlockhash("confirmed");
        tx.recentBlockhash = blockhash;
        tx.feePayer = fromPk;

        setFundStatus("Approve the USDC transfer in your Solana wallet...");
        const signed = await signTx(tx);
        const sig = await connection.sendRawTransaction(signed.serialize());
        // Persist signature immediately so transient confirmation/verify errors never lose it.
        setManualTxHash(sig);
        setFundStatus(`Sent Solana tx ${sig.slice(0, 12)}… waiting for finalization...`);
        await confirmSolanaSignatureHttp(connection, sig, "finalized");
        await verifyCryptoDeposit(fundingWallet, "solana", sig, isFundingTopNewsTipJar);
      } else {
        const treasury =
          fundingWallet === "reputation"
            ? activeFundingConfig.revenueEthereumTreasury || activeFundingConfig.ethereumTreasury
            : activeFundingConfig.ethereumTreasury;
        if (!treasury) {
          throw new Error("Ethereum USDC treasury address is not configured yet.");
        }
        if (
          activeFundingConfig.ethereumUsdcContract.toLowerCase() !==
          CANONICAL_ETHEREUM_USDC_CONTRACT
        ) {
          throw new Error("Invalid Ethereum USDC contract configured on server.");
        }
        const linkedEthAddrs = getLinkedWalletAddressesForChain(user, wallets, "ethereum");
        if (linkedEthAddrs.length === 0) {
          linkWallet("ethereum-only");
          throw new Error(
            "No Ethereum wallet is linked to your account yet. Link your Ethereum wallet first before sending USDC so your deposit can be verified.",
          );
        }
        const txHash = await sendEthereumUsdcTransfer({
          recipientAddress: treasury,
          amountMicro: microUsdc,
          allowedFromAddresses: linkedEthAddrs,
          unlinkedWalletMessage: (activeAddr) =>
            `Active Ethereum wallet (${shortAddress(activeAddr, 6, 4)}) is not linked to your account. Switch your wallet extension to a linked Ethereum address (${linkedEthAddrs.map((a) => shortAddress(a, 6, 4)).join(", ")}) or link this wallet in your Profile first before sending USDC.`,
          onAwaitingApproval: () =>
            setFundStatus("Approve the USDC transfer in your Ethereum wallet..."),
        });

        setManualTxHash(txHash);
        setFundStatus(
          `Submitted Ethereum tx ${txHash.slice(0, 14)}… Once it reaches 12 confirmations (~2.5 min), click "Verify Tx" below to credit your wallet.`,
        );
      }
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "USDC funding failed.");
    } finally {
      setFundBusy(false);
    }
  };

  const handleManualVerify = async () => {
    if (!fundingWallet || !manualTxHash.trim() || fundBusy) return;
    setFundError(null);
    setFundStatus(null);
    setFundBusy(true);
    try {
      await verifyCryptoDeposit(fundingWallet, fundChain, manualTxHash, isFundingTopNewsTipJar);
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "Could not verify transaction.");
    } finally {
      setFundBusy(false);
    }
  };

  const handleCardCheckout = async () => {
    if (!fundingWallet || fundBusy || !activeFundingConfig?.cardEnabled || isFundingPausedByL1Outage) {
      return;
    }
    setFundError(null);
    setFundStatus(null);
    const amount = Number(fundAmount.trim());
    if (!Number.isFinite(amount) || amount < 1) {
      setFundError("Credit card funding minimum is $1.00.");
      return;
    }
    setFundBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await apiFetch("/wallets/me/fund/card-checkout", {
        method: "POST",
        token,
        json: { wallet: fundingWallet, amountUsdc: amount },
      });
      if (!res.ok) {
        throw new Error(
          await extractApiError(res, "Credit card checkout is not available right now."),
        );
      }
      const payload = (await res.json().catch(() => null)) as {
        checkoutUrl?: string;
        mode?: string;
      } | null;
      if (!payload?.checkoutUrl) {
        throw new Error("Credit card checkout is not available right now.");
      }
      const safeCheckoutUrl = validateCheckoutRedirectUrl(
        payload.checkoutUrl,
        payload.mode,
        activeFundingConfig?.cardOnrampUrl,
      );
      window.location.href = safeCheckoutUrl;
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "Unable to start card checkout.");
    } finally {
      setFundBusy(false);
    }
  };

  const handleWithdraw = async () => {
    if (!data || withdrawBusy || withdrawInFlightRef.current) return;
    withdrawInFlightRef.current = true;
    setWithdrawBusy(true);
    setWithdrawError(null);
    setWithdrawSuccess(null);

    try {
      const amount = Number(withdrawAmount.trim());
      if (!Number.isFinite(amount) || amount < effectiveMinWithdrawUsdc) {
        setWithdrawError(`Minimum withdrawal is $${effectiveMinWithdrawUsdc.toFixed(2)} USDC.`);
        return;
      }
      if (data.commentEarningsMicroUsdc !== undefined) {
        const requestedMicro = parseUsdcMicro(withdrawAmount);
        const availMicro = safeBigInt(data.commentEarningsMicroUsdc, 0n);
        if (!requestedMicro || requestedMicro > availMicro) {
          setWithdrawError("Amount exceeds your withdrawable Comment Earnings balance.");
          return;
        }
      } else if (amount > data.commentEarningsUsdc) {
        setWithdrawError("Amount exceeds your withdrawable Comment Earnings balance.");
        return;
      }
      const addrErr = await validateWithdrawDestination(withdrawChain, withdrawAddress);
      if (addrErr) {
        setWithdrawError(addrErr);
        return;
      }

      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res =
        dataSource === "l1"
          ? await cpMoneyFetch("/api/wallets/me/withdraw", {
              method: "POST",
              token,
              json: {
                amountUsdc: amount,
                chain: withdrawChain,
                destinationAddress: withdrawAddress.trim(),
              },
            })
          : await apiFetch("/wallets/me/withdraw", {
              method: "POST",
              token,
              json: {
                amountUsdc: amount,
                chain: withdrawChain,
                destinationAddress: withdrawAddress.trim(),
              },
            });
      if (!res.ok) {
        throw new Error(await extractApiError(res, `Withdrawal request failed (${res.status})`));
      }
      setWithdrawSuccess(
        `Withdrawal of ${formatUsdc(amount)} USDC (${withdrawChain}) requested.`,
      );
      setWithdrawAmount("");
      setWithdrawAddress("");
      await loadWallets();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : "Withdrawal failed.");
    } finally {
      withdrawInFlightRef.current = false;
      setWithdrawBusy(false);
    }
  };

  if (!authenticated) return null;
  if (loading) {
    return (
      <div id="usdc-wallets" style={{ margin: "14px 0", fontSize: "12px", color: "#828282" }}>
        Loading USDC wallets...
      </div>
    );
  }
  if (loadError || !data) {
    return (
      <div
        id="usdc-wallets"
        style={{
          margin: "14px 0",
          padding: "10px",
          backgroundColor: "#fff",
          border: "1px solid #ddd",
          borderRadius: "6px",
          fontSize: "12px",
        }}
      >
        <div style={{ color: "#c00", marginBottom: "6px" }}>
          {loadError || "Could not load USDC wallets."}
        </div>
        <button type="button" onClick={() => void loadWallets()} style={{ cursor: "pointer" }}>
          Retry
        </button>
      </div>
    );
  }

  const accruedPrizeMicro = safeBigInt(data.accruedPrizePoolMicroUsdc, 0n);
  const primaryOnChainClaimableMicro = safeBigInt(
    data.accruedPrizePoolByRail?.onChainClaimableMicroUsdc,
    0n,
  );
  const primaryOffChainCollectibleMicro = safeBigInt(
    data.accruedPrizePoolByRail?.offChainCollectibleMicroUsdc,
    0n,
  );
  const primaryPendingSyncMicro = safeBigInt(
    data.accruedPrizePoolByRail?.pendingSyncMicroUsdc,
    0n,
  );
  const primaryClaimableMicro = data.accruedPrizePoolByRail
    ? primaryOnChainClaimableMicro + primaryOffChainCollectibleMicro
    : accruedPrizeMicro;
  const primaryClaimableUsdc = Number(primaryClaimableMicro) / 1_000_000;
  const primaryPendingSyncUsdc = Number(primaryPendingSyncMicro) / 1_000_000;
  const primaryOnChainOnlyWithoutSolWallet =
    Boolean(data.accruedPrizePoolByRail) &&
    primaryOnChainClaimableMicro >= 10_000n &&
    primaryOffChainCollectibleMicro < 10_000n &&
    allSolanaWalletCandidates.length === 0;

  // M-7: Floor legacyEarningsUsdc to exact cents from micro-USDC so button label & POST payload match.
  const legacyEarningsRawMicro =
    legacyData?.commentEarningsMicroUsdc !== undefined
      ? safeBigInt(legacyData.commentEarningsMicroUsdc, 0n)
      : BigInt(
          Math.max(0, Math.floor((legacyData?.commentEarningsUsdc ?? 0) * 1_000_000 + 1e-6)),
        );
  const legacyEarningsUsdc = Number(legacyEarningsRawMicro / 10_000n) / 100;
  const legacyTipJarUsdc = legacyData?.tipJarUsdc ?? 0;
  const legacyAccruedMicro = safeBigInt(legacyData?.accruedPrizePoolMicroUsdc, 0n);
  const legacyAccruedUsdc = Number(legacyAccruedMicro) / 1_000_000;
  const legacyOnChainClaimableMicro = safeBigInt(
    legacyData?.accruedPrizePoolByRail?.onChainClaimableMicroUsdc,
    0n,
  );
  const legacyOffChainCollectibleMicro = safeBigInt(
    legacyData?.accruedPrizePoolByRail?.offChainCollectibleMicroUsdc,
    0n,
  );
  const legacyPendingSyncMicro = safeBigInt(
    legacyData?.accruedPrizePoolByRail?.pendingSyncMicroUsdc,
    0n,
  );
  const legacyClaimableMicro = legacyData?.accruedPrizePoolByRail
    ? legacyOnChainClaimableMicro + legacyOffChainCollectibleMicro
    : legacyAccruedMicro;
  const legacyClaimableUsdc = Number(legacyClaimableMicro) / 1_000_000;
  const legacyPendingSyncUsdc = Number(legacyPendingSyncMicro) / 1_000_000;
  const legacyOnChainOnlyWithoutSolWallet =
    Boolean(legacyData?.accruedPrizePoolByRail) &&
    legacyOnChainClaimableMicro >= 10_000n &&
    legacyOffChainCollectibleMicro < 10_000n &&
    allSolanaWalletCandidates.length === 0;
  const hasLegacyFunds =
    dataSource === "l1" &&
    (legacyEarningsUsdc > 0 || legacyTipJarUsdc > 0 || legacyAccruedMicro >= 10_000n);

  const claimAcrossAllSolanaWallets = async (params: {
    token: string;
    poolFetcher: typeof apiFetch;
    splitterPath: string;
    confirmFailureFallback: string;
  }): Promise<{
    claimed: boolean;
    claimedUsdc: number;
    poolCount: number;
    walletsClaimed: string[];
  }> => {
    if (allSolanaWalletCandidates.length === 0) {
      return { claimed: false, claimedUsdc: 0, poolCount: 0, walletsClaimed: [] };
    }

    // M-17: Fetch a fresh prepared splitter tx immediately before signing EACH wallet
    // so earlier wallet finalizations never expire subsequent wallets' blockhashes.
    let totalClaimedUsdc = 0;
    let totalPoolCount = 0;
    const walletsClaimed: string[] = [];
    try {
      for (const candidate of allSolanaWalletCandidates) {
        const res = await tryClaimSolanaSplitter({
          token: params.token,
          poolFetcher: params.poolFetcher,
          splitterPath: params.splitterPath,
          solWallet: candidate.solWallet,
          solAddr: candidate.solAddr,
          confirmFailureFallback: params.confirmFailureFallback,
        });
        if (res.claimed) {
          totalClaimedUsdc += res.claimedUsdc;
          totalPoolCount += res.poolCount;
          walletsClaimed.push(res.walletAddress);
        }
      }
    } catch (err) {
      if (walletsClaimed.length > 0) {
        const partial: PartialSplitterClaimSummary = {
          claimedUsdc: totalClaimedUsdc,
          poolCount: totalPoolCount,
          walletsClaimed: [...walletsClaimed],
        };
        if (err instanceof SplitterConfirmError) {
          throw new SplitterConfirmError(
            err.message,
            {
              txSignature: err.pending.txSignature,
              walletAddress: err.pending.walletAddress,
              splitterPdas: err.pending.splitterPdas,
              splitterPath: err.pending.splitterPath,
            },
            partial,
          );
        }
        throw new PartialSplitterClaimError(
          err instanceof Error ? err.message : "On-chain splitter claim failed.",
          partial,
        );
      }
      throw err;
    }
    return {
      claimed: walletsClaimed.length > 0,
      claimedUsdc: totalClaimedUsdc,
      poolCount: totalPoolCount,
      walletsClaimed,
    };
  };

  const handleRetrySplitterConfirm = async (
    pending: PendingSplitterConfirmation,
    isLegacy: boolean,
  ) => {
    if (isLegacy ? legacyBusy : collectBusy) return;
    if (isLegacy) {
      setLegacyBusy(true);
      setLegacyMsg(null);
      setLegacyErr(null);
    } else {
      setCollectBusy(true);
      setCollectMsg(null);
      setCollectErr(null);
    }
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      // L-8: Route splitter retry fetcher strictly off pending.splitterPath (not current dataSource).
      const poolFetcher = pending.splitterPath.startsWith("/api/") ? cpMoneyFetch : apiFetch;
      const confRes = await poolFetcher(pending.splitterPath, {
        method: "POST",
        token,
        json: {
          txSignature: pending.txSignature,
          walletAddress: pending.walletAddress,
          splitterPdas: pending.splitterPdas,
        },
      });
      if (!confRes.ok) {
        const msg = await extractApiError(
          confRes,
          "Splitter confirmation retry failed. The transaction may still be finalizing.",
        );
        if (isLegacy) {
          setPendingLegacySplitterConfirm({ ...pending, errorMessage: msg });
          setLegacyErr(msg);
        } else {
          setPendingSplitterConfirm({ ...pending, errorMessage: msg });
          setCollectErr(msg);
        }
        return;
      }
      const conf = (await confRes.json().catch(() => null)) as {
        claimedMicroUsdc?: string;
      } | null;
      const claimedUsdc = Number(safeBigInt(conf?.claimedMicroUsdc, 0n)) / 1_000_000;
      const msg = `Confirmed on-chain claim of ${formatUsdc(claimedUsdc)} USDC to ${shortAddress(pending.walletAddress, 4, 4)}!`;
      if (isLegacy) {
        setPendingLegacySplitterConfirm(null);
        setLegacyMsg(msg);
      } else {
        setPendingSplitterConfirm(null);
        setCollectMsg(msg);
      }
      await loadWallets();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Confirmation retry failed.";
      if (isLegacy) {
        setPendingLegacySplitterConfirm({ ...pending, errorMessage: msg });
        setLegacyErr(msg);
      } else {
        setPendingSplitterConfirm({ ...pending, errorMessage: msg });
        setCollectErr(msg);
      }
    } finally {
      if (isLegacy) setLegacyBusy(false);
      else setCollectBusy(false);
    }
  };

  const handleCollectPrizeRewards = async () => {
    if (collectBusy) return;
    if (primaryOnChainOnlyWithoutSolWallet) {
      setCollectMsg(null);
      setCollectErr(
        "Your claimable prize pool rewards are held in an on-chain Solana splitter vault. Link a Solana wallet first to claim them directly on-chain.",
      );
      linkWallet("solana-only");
      return;
    }
    setCollectBusy(true);
    setCollectMsg(null);
    setCollectErr(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }

      // Check claimable on-chain Solana Multi-Splitter vaults across ALL linked Solana wallets (M-11).
      const useL1 = dataSource === "l1";
      const poolFetcher = useL1 ? cpMoneyFetch : apiFetch;
      const splitterPath = useL1 ? "/api/pools/claim/splitter" : "/pools/claim/splitter";
      const splitterClaim = await claimAcrossAllSolanaWallets({
        token,
        poolFetcher,
        splitterPath,
        confirmFailureFallback: "On-chain withdraw succeeded, confirmation failed.",
      });
      if (splitterClaim.claimed) {
        setPendingSplitterConfirm(null);
        const walletLabel = splitterClaim.walletsClaimed
          .map((w) => shortAddress(w, 4, 4))
          .join(", ");
        setCollectMsg(
          `Withdrew ${formatUsdc(splitterClaim.claimedUsdc)} USDC directly from ${splitterClaim.poolCount} on-chain Solana splitter ${
            splitterClaim.poolCount === 1 ? "vault" : "vaults"
          } (${walletLabel})!`,
        );
        await loadWallets();
        return;
      }

      const res = useL1
        ? await cpMoneyFetch("/api/pools/claim", {
            method: "POST",
            token,
            json: { mode: "wallet" },
          })
        : await apiFetch("/pools/collect", {
            method: "POST",
            token,
            json: {},
          });
      if (!res.ok) {
        throw new Error(
          await extractApiError(res, `Could not collect prize pool rewards (${res.status})`),
        );
      }
      const json = (await res.json().catch(() => null)) as {
        collectedUsdc?: number;
        collectedMicroUsdc?: string;
      } | null;
      const collectedDollars =
        typeof json?.collectedUsdc === "number"
          ? json.collectedUsdc
          : microUsdcStringToNumber(json?.collectedMicroUsdc);
      setCollectMsg(`Collected ${formatUsdc(collectedDollars)} USDC into Comment Earnings!`);
      await loadWallets();
    } catch (err) {
      const partial =
        err instanceof SplitterConfirmError || err instanceof PartialSplitterClaimError
          ? err.partialClaim
          : undefined;
      if (partial && partial.walletsClaimed.length > 0) {
        const walletLabel = partial.walletsClaimed.map((w) => shortAddress(w, 4, 4)).join(", ");
        setCollectMsg(
          `Partially claimed ${formatUsdc(partial.claimedUsdc)} USDC from ${partial.poolCount} on-chain ${
            partial.poolCount === 1 ? "vault" : "vaults"
          } (${walletLabel}) before a subsequent wallet failed.`,
        );
      }
      if (err instanceof SplitterConfirmError) {
        setPendingSplitterConfirm(err.pending);
        setCollectErr(err.message);
      } else {
        setCollectErr(err instanceof Error ? err.message : "Collection failed.");
      }
      await loadWallets().catch(() => {});
    } finally {
      setCollectBusy(false);
    }
  };

  const handleCollectLegacyRewards = async () => {
    if (legacyBusy) return;
    if (legacyOnChainOnlyWithoutSolWallet) {
      setLegacyMsg(null);
      setLegacyErr(
        "Your legacy prize pool rewards are held in an on-chain Solana splitter vault. Link a Solana wallet first to claim them directly on-chain.",
      );
      linkWallet("solana-only");
      return;
    }
    setLegacyBusy(true);
    setLegacyMsg(null);
    setLegacyErr(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      // Check legacy TopNews Solana splitter across ALL linked Solana wallets (M-11).
      const splitterClaim = await claimAcrossAllSolanaWallets({
        token,
        poolFetcher: apiFetch,
        splitterPath: "/pools/claim/splitter",
        confirmFailureFallback: "Legacy splitter confirm failed.",
      });
      if (splitterClaim.claimed) {
        setPendingLegacySplitterConfirm(null);
        const walletLabel = splitterClaim.walletsClaimed
          .map((w) => shortAddress(w, 4, 4))
          .join(", ");
        setLegacyMsg(
          `Withdrew ${formatUsdc(splitterClaim.claimedUsdc)} USDC from legacy on-chain splitter rewards to ${walletLabel}!`,
        );
        await loadWallets();
        return;
      }
      const res = await apiFetch("/pools/collect", {
        method: "POST",
        token,
        json: {},
      });
      if (!res.ok) {
        throw new Error(await extractApiError(res, `Could not collect legacy rewards (${res.status})`));
      }
      const json = (await res.json().catch(() => null)) as { collectedUsdc?: number } | null;
      setLegacyMsg(`Collected ${formatUsdc(json?.collectedUsdc ?? 0)} USDC into your legacy balance!`);
      await loadWallets();
    } catch (err) {
      const partial =
        err instanceof SplitterConfirmError || err instanceof PartialSplitterClaimError
          ? err.partialClaim
          : undefined;
      if (partial && partial.walletsClaimed.length > 0) {
        const walletLabel = partial.walletsClaimed.map((w) => shortAddress(w, 4, 4)).join(", ");
        setLegacyMsg(
          `Partially claimed ${formatUsdc(partial.claimedUsdc)} USDC from ${partial.poolCount} legacy ${
            partial.poolCount === 1 ? "vault" : "vaults"
          } (${walletLabel}) before a subsequent wallet failed.`,
        );
      }
      if (err instanceof SplitterConfirmError) {
        setPendingLegacySplitterConfirm(err.pending);
        setLegacyErr(err.message);
      } else {
        setLegacyErr(err instanceof Error ? err.message : "Legacy collection failed.");
      }
      await loadWallets().catch(() => {});
    } finally {
      setLegacyBusy(false);
    }
  };

  const handleWithdrawLegacy = async () => {
    if (legacyBusy || legacyWithdrawInFlightRef.current || legacyEarningsUsdc <= 0) return;
    legacyWithdrawInFlightRef.current = true;
    setLegacyBusy(true);
    setLegacyErr(null);
    setLegacyMsg(null);
    try {
      if (legacyEarningsUsdc < 5) {
        setLegacyErr("Minimum $5.00 USDC for legacy withdrawal.");
        return;
      }
      const addrErr = await validateWithdrawDestination(legacyWithdrawChain, legacyWithdrawAddr);
      if (addrErr) {
        setLegacyErr(addrErr);
        return;
      }
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await apiFetch("/wallets/me/withdraw", {
        method: "POST",
        token,
        json: {
          amountUsdc: legacyEarningsUsdc,
          chain: legacyWithdrawChain,
          destinationAddress: legacyWithdrawAddr.trim(),
        },
      });
      if (!res.ok) {
        throw new Error(await extractApiError(res, `Legacy withdrawal failed (${res.status})`));
      }
      setLegacyMsg(`Requested withdrawal of ${formatUsdc(legacyEarningsUsdc)} USDC from legacy balance.`);
      setLegacyWithdrawAddr("");
      await loadWallets();
    } catch (err) {
      setLegacyErr(err instanceof Error ? err.message : "Legacy withdrawal failed.");
    } finally {
      legacyWithdrawInFlightRef.current = false;
      setLegacyBusy(false);
    }
  };

  const activeTreasury = activeFundingConfig
    ? fundChain === "solana"
      ? fundingWallet === "reputation"
        ? activeFundingConfig.revenueSolanaTreasury || activeFundingConfig.solanaTreasury
        : activeFundingConfig.solanaTreasury
      : fundingWallet === "reputation"
        ? activeFundingConfig.revenueEthereumTreasury || activeFundingConfig.ethereumTreasury
        : activeFundingConfig.ethereumTreasury
    : null;

  const formattedCommentEarnings =
    data.commentEarningsMicroUsdc !== undefined
      ? fmtMicroUsdc(data.commentEarningsMicroUsdc)
      : formatUsdcTruncated(data.commentEarningsUsdc);
  const canSubmitWithdraw =
    data.commentEarningsMicroUsdc !== undefined
      ? safeBigInt(data.commentEarningsMicroUsdc, 0n) >=
        BigInt(effectiveMinWithdrawUsdc) * 1_000_000n
      : data.commentEarningsUsdc >= effectiveMinWithdrawUsdc;

  const karmaScore =
    typeof data.karma === "number"
      ? data.karma
      : typeof karma === "number"
        ? karma
        : 0;

  const cardStyle: React.CSSProperties = {
    backgroundColor: "#ffffff",
    border: "1px solid #d9d9d9",
    borderRadius: "6px",
    padding: "12px",
    flex: "1 1 175px",
    minWidth: "165px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: "8px",
  };

  return (
    <div
      id="usdc-wallets"
      data-clarity-mask="true"
      style={{
        margin: "16px 0",
        padding: "14px",
        backgroundColor: "#f0f4f4",
        border: "1px solid #d5dede",
        borderRadius: "6px",
        fontFamily: "Verdana, Geneva, sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          marginBottom: "10px",
        }}
      >
        <div style={{ fontWeight: 700, fontSize: "13px", color: "#111" }}>
          USDC Wallets &amp; Karma
        </div>
      </div>

      <ReputationSnapshotBanner style={{ marginBottom: "10px" }} />

      {/* Unified L1 outage fallback banner (prevents cross-backend deposits to legacy treasuries) */}
      {isL1FallbackToLegacy && (
        <div
          style={{
            marginBottom: "10px",
            padding: "9px 11px",
            backgroundColor: "#fff4e5",
            border: "1px solid #f0b949",
            borderRadius: "5px",
            fontSize: "11px",
            color: "#5c3b00",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <div>
            <strong>Unified L1 wallet service is temporarily unreachable</strong> — showing your
            legacy TopNews wallet snapshot. Funding and settings changes are paused until L1
            reconnects so deposits are never routed to the wrong treasury.
          </div>
          <button
            type="button"
            onClick={() => void loadWallets()}
            style={{
              fontSize: "10.5px",
              padding: "4px 9px",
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

      {/* Legacy pre-unification TopNews balance banner (ONLY rendered in L1 mode if user has > $0 remaining) */}
      {hasLegacyFunds && (
        <div
          style={{
            marginBottom: "10px",
            padding: "9px 11px",
            backgroundColor: "#fff8e6",
            border: "1px solid #e6c677",
            borderRadius: "5px",
            fontSize: "11px",
            color: "#4a3800",
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: "4px" }}>
            Previous Wallet Balance (Legacy)
          </div>
          <div style={{ marginBottom: "6px", lineHeight: 1.45 }}>
            You have{" "}
            {legacyEarningsUsdc > 0 && (
              <strong>{formatUsdcTruncated(legacyEarningsUsdc)} USDC earnings</strong>
            )}
            {legacyEarningsUsdc > 0 && legacyAccruedMicro >= 10_000n && " + "}
            {legacyClaimableMicro >= 10_000n && (
              <strong>{formatUsdc(legacyClaimableUsdc)} USDC ready to claim</strong>
            )}
            {legacyClaimableMicro >= 10_000n && legacyPendingSyncMicro >= 10_000n && " + "}
            {legacyPendingSyncMicro >= 10_000n && (
              <strong>{formatUsdc(legacyPendingSyncUsdc)} USDC pending on-chain sync</strong>
            )}
            {legacyClaimableMicro < 10_000n &&
              legacyPendingSyncMicro < 10_000n &&
              legacyAccruedMicro >= 10_000n && (
                <strong>{formatUsdc(legacyAccruedUsdc)} USDC accrued rewards</strong>
              )}
            {(legacyEarningsUsdc > 0 || legacyAccruedMicro >= 10_000n) &&
              legacyTipJarUsdc > 0 &&
              " + "}
            {legacyTipJarUsdc > 0 && (
              <strong>{formatUsdc(legacyTipJarUsdc)} USDC legacy Tip Jar</strong>
            )}
            {" "}on your TopNews prize pool account.
            {legacyTipJarUsdc > 0 && (
              <span>
                {" "}
                Your legacy Tip Jar remains spendable on paid DMs and story bounties.
              </span>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            {legacyClaimableMicro >= 10_000n ? (
              legacyOnChainOnlyWithoutSolWallet ? (
                <button
                  type="button"
                  disabled={legacyBusy}
                  onClick={() => void handleCollectLegacyRewards()}
                  style={{
                    fontSize: "10px",
                    padding: "4px 8px",
                    backgroundColor: "#053eff",
                    color: "#fff",
                    border: "none",
                    borderRadius: "3px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Link Solana Wallet to Claim
                </button>
              ) : (
                <button
                  type="button"
                  disabled={legacyBusy}
                  onClick={() => void handleCollectLegacyRewards()}
                  style={{
                    fontSize: "10px",
                    padding: "4px 8px",
                    backgroundColor: "#0d7a4f",
                    color: "#fff",
                    border: "none",
                    borderRadius: "3px",
                    fontWeight: 700,
                    cursor: legacyBusy ? "wait" : "pointer",
                  }}
                >
                  {legacyBusy ? "Collecting..." : "Collect Rewards"}
                </button>
              )
            ) : legacyPendingSyncMicro >= 10_000n ? (
              <span style={{ fontSize: "10px", color: "#2554a3", fontWeight: 600 }}>
                Queued for automatic on-chain Solana splitter drip (claimable once synced).
              </span>
            ) : null}
            {legacyEarningsUsdc >= 5 ? (
              <>
                <select
                  value={legacyWithdrawChain}
                  onChange={(e) => setLegacyWithdrawChain(e.target.value as UsdcChain)}
                  style={{ fontSize: "10px", padding: "3px 5px" }}
                >
                  <option value="solana">USDC (Solana)</option>
                  <option value="ethereum">USDC (Ethereum)</option>
                </select>
                <input
                  type="text"
                  value={legacyWithdrawAddr}
                  onChange={(e) => setLegacyWithdrawAddr(e.target.value)}
                  placeholder={
                    legacyWithdrawChain === "solana"
                      ? "Destination Solana USDC address..."
                      : "Destination Ethereum (0x...) USDC address..."
                  }
                  style={{ fontSize: "10px", padding: "3px 6px", minWidth: "180px", flex: 1 }}
                />
                <button
                  type="button"
                  disabled={legacyBusy}
                  onClick={() => void handleWithdrawLegacy()}
                  style={{
                    fontSize: "10px",
                    padding: "4px 8px",
                    backgroundColor: "#8a5a00",
                    color: "#fff",
                    border: "none",
                    borderRadius: "3px",
                    fontWeight: 700,
                    cursor: legacyBusy ? "wait" : "pointer",
                  }}
                >
                  {legacyBusy ? "Processing..." : `Withdraw ${formatUsdcTruncated(legacyEarningsUsdc)}`}
                </button>
              </>
            ) : legacyEarningsUsdc > 0 ? (
              <span style={{ fontSize: "10px", color: "#6b4f00", fontStyle: "italic" }}>
                Legacy withdrawals require at least $5.00 USDC (collect any accrued legacy rewards
                first to combine toward the $5.00 minimum).
              </span>
            ) : null}
          </div>
          {legacyClaimableSplitterWallets.length > 0 && (
            <div style={{ marginBottom: "6px", fontSize: "10px", color: "#0d7a4f" }}>
              On-chain splitter shares ready on:{" "}
              {legacyClaimableSplitterWallets.map((w, idx) => (
                <span key={w.walletAddress}>
                  {idx > 0 ? ", " : ""}
                  <strong>{shortAddress(w.walletAddress, 4, 4)}</strong> (
                  {w.poolCount} {w.poolCount === 1 ? "vault" : "vaults"}
                  {w.availableMicroUsdc > 0n ? ` · ${fmtMicroUsdc(w.availableMicroUsdc)}` : ""})
                </span>
              ))}
            </div>
          )}
          {legacyMsg && (
            <div style={{ marginTop: "5px", color: "#0d7a4f", fontWeight: 600 }}>{legacyMsg}</div>
          )}
          {legacyErr && (
            <div style={{ marginTop: "5px", color: "#c00", fontWeight: 600 }}>{legacyErr}</div>
          )}
          {pendingLegacySplitterConfirm && (
            <div
              style={{
                marginTop: "6px",
                padding: "6px 8px",
                backgroundColor: "#fff1f1",
                border: "1px solid #f0b8b8",
                borderRadius: "4px",
                fontSize: "10px",
                color: "#7f1d1d",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span>
                On-chain tx sent ({shortAddress(pendingLegacySplitterConfirm.txSignature, 6, 4)})
                {safeSolscanTxHref(pendingLegacySplitterConfirm.txSignature) ? (
                  <>
                    {" · "}
                    <a
                      href={safeSolscanTxHref(pendingLegacySplitterConfirm.txSignature)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "#053eff", textDecoration: "underline", fontWeight: 700 }}
                    >
                      View on Solscan ↗
                    </a>
                  </>
                ) : null}
              </span>
              <button
                type="button"
                disabled={legacyBusy}
                onClick={() => void handleRetrySplitterConfirm(pendingLegacySplitterConfirm, true)}
                style={{
                  fontSize: "10px",
                  padding: "3px 8px",
                  backgroundColor: "#9f1c1c",
                  color: "#fff",
                  border: "none",
                  borderRadius: "3px",
                  fontWeight: 700,
                  cursor: legacyBusy ? "wait" : "pointer",
                }}
              >
                {legacyBusy ? "Retrying..." : "Retry Confirmation"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Top-level funding feedback (e.g. Stripe redirect confirmation when drawer is closed) */}
      {!fundingWallet && fundStatus && (
        <div style={{ marginBottom: "10px", fontSize: "11px", color: "#0d7a4f", fontWeight: 600 }}>
          {fundStatus}
        </div>
      )}
      {!fundingWallet && fundError && (
        <div style={{ marginBottom: "10px", fontSize: "11px", color: "#c00", fontWeight: 600 }}>
          {fundError}
        </div>
      )}

      {/* 3 USDC Wallet Cards + Karma Score */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
        {/* 1. Comment Earnings */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#222" }}>
              1. Comment Earnings
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#0d7a4f", margin: "6px 0 4px" }}>
              {formattedCommentEarnings}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>USDC</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              Earned from tips &amp; daily board prize pools. Can be withdrawn to your USDC wallet.
            </div>
            {primaryClaimableMicro >= 10_000n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#e6f5ee",
                  border: "1px solid #a7dfc4",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#0d7a4f",
                }}
              >
                <strong>+{formatUsdc(primaryClaimableUsdc)} USDC</strong> daily prize pool rewards ready!
                {primaryPendingSyncMicro >= 10_000n && (
                  <span> (+{formatUsdc(primaryPendingSyncUsdc)} USDC pending on-chain sync)</span>
                )}
              </div>
            ) : primaryPendingSyncMicro >= 10_000n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#eef4ff",
                  border: "1px solid #bcd2f7",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#2554a3",
                }}
              >
                <strong>+{formatUsdc(primaryPendingSyncUsdc)} USDC</strong> queued for automatic
                on-chain Solana splitter drip (claimable once synced).
              </div>
            ) : accruedPrizeMicro > 0n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#f7f9f9",
                  border: "1px solid #d5dede",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#555",
                }}
              >
                Accruing <strong>{fmtMicroUsdc(accruedPrizeMicro)} USDC</strong> in daily prize pool
                rewards (collectible once ≥ $0.01).
              </div>
            ) : dataSource === "l1" && legacyClaimableMicro >= 10_000n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#fff8e6",
                  border: "1px solid #e6c677",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#5c4200",
                }}
              >
                <strong>+{formatUsdc(legacyClaimableUsdc)} USDC</strong> ready in TopNews board
                prize pools (collect in banner above).
                {legacyPendingSyncMicro >= 10_000n && (
                  <span> (+{formatUsdc(legacyPendingSyncUsdc)} USDC pending on-chain sync)</span>
                )}
              </div>
            ) : dataSource === "l1" && legacyPendingSyncMicro >= 10_000n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#eef4ff",
                  border: "1px solid #bcd2f7",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#2554a3",
                }}
              >
                <strong>+{formatUsdc(legacyPendingSyncUsdc)} USDC</strong> in TopNews board prize
                pools queued for automatic on-chain Solana splitter drip (claimable once synced).
              </div>
            ) : dataSource === "l1" && legacyAccruedMicro >= 10_000n ? (
              <div
                style={{
                  marginTop: "6px",
                  padding: "5px 7px",
                  backgroundColor: "#fff8e6",
                  border: "1px solid #e6c677",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#5c4200",
                }}
              >
                <strong>+{formatUsdc(legacyAccruedUsdc)} USDC</strong> accrued in TopNews board
                prize pools (see banner above).
              </div>
            ) : null}
            {claimableSplitterWallets.length > 0 && (
              <div style={{ marginTop: "4px", fontSize: "10px", color: "#0d7a4f", lineHeight: 1.4 }}>
                Claimable on-chain via:{" "}
                {claimableSplitterWallets.map((w, idx) => (
                  <span key={w.walletAddress}>
                    {idx > 0 ? ", " : ""}
                    <strong>{shortAddress(w.walletAddress, 4, 4)}</strong> ({w.poolCount}{" "}
                    {w.poolCount === 1 ? "vault" : "vaults"}
                    {w.availableMicroUsdc > 0n ? ` · ${fmtMicroUsdc(w.availableMicroUsdc)}` : ""})
                  </span>
                ))}
              </div>
            )}
            {collectMsg && (
              <div style={{ marginTop: "4px", fontSize: "10px", color: "#0d7a4f", fontWeight: 600 }}>
                {collectMsg}
              </div>
            )}
            {collectErr && (
              <div style={{ marginTop: "4px", fontSize: "10px", color: "#c00" }}>
                {collectErr}
              </div>
            )}
            {pendingSplitterConfirm && (
              <div
                style={{
                  marginTop: "6px",
                  padding: "6px 8px",
                  backgroundColor: "#fff1f1",
                  border: "1px solid #f0b8b8",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#7f1d1d",
                  display: "flex",
                  flexDirection: "column",
                  gap: "5px",
                }}
              >
                <div>
                  Tx preserved: <code>{shortAddress(pendingSplitterConfirm.txSignature, 6, 4)}</code>
                  {safeSolscanTxHref(pendingSplitterConfirm.txSignature) ? (
                    <>
                      {" · "}
                      <a
                        href={safeSolscanTxHref(pendingSplitterConfirm.txSignature)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "#053eff", textDecoration: "underline", fontWeight: 700 }}
                      >
                        Solscan ↗
                      </a>
                    </>
                  ) : null}
                </div>
                <div>
                  <button
                    type="button"
                    disabled={collectBusy}
                    onClick={() => void handleRetrySplitterConfirm(pendingSplitterConfirm, false)}
                    style={{
                      fontSize: "10px",
                      padding: "3px 8px",
                      backgroundColor: "#9f1c1c",
                      color: "#fff",
                      border: "none",
                      borderRadius: "3px",
                      fontWeight: 700,
                      cursor: collectBusy ? "wait" : "pointer",
                    }}
                  >
                    {collectBusy ? "Retrying..." : "Retry Confirmation"}
                  </button>
                </div>
              </div>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {primaryClaimableMicro >= 10_000n &&
              (primaryOnChainOnlyWithoutSolWallet ? (
                <button
                  type="button"
                  disabled={collectBusy}
                  onClick={() => void handleCollectPrizeRewards()}
                  style={{
                    fontSize: "11px",
                    padding: "4px 9px",
                    cursor: "pointer",
                    backgroundColor: "#053eff",
                    color: "#fff",
                    border: "none",
                    borderRadius: "3px",
                    fontWeight: 700,
                  }}
                >
                  Link Solana Wallet to Claim
                </button>
              ) : (
                <button
                  type="button"
                  disabled={collectBusy}
                  onClick={() => void handleCollectPrizeRewards()}
                  style={{
                    fontSize: "11px",
                    padding: "4px 9px",
                    cursor: collectBusy ? "wait" : "pointer",
                    backgroundColor: "#0d7a4f",
                    color: "#fff",
                    border: "none",
                    borderRadius: "3px",
                    fontWeight: 700,
                  }}
                >
                  {collectBusy ? "Collecting..." : "Collect Rewards"}
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                setFundingWallet(null);
                setShowWithdraw((v) => !v);
                setWithdrawError(null);
                setWithdrawSuccess(null);
              }}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
            >
              {showWithdraw ? "Close Withdraw" : "Withdraw USDC"}
            </button>
          </div>
        </div>

        {/* 2. Reputation Wallet */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#222" }}>
              2. Reputation Wallet
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#053eff", margin: "6px 0 4px" }}>
              {formatUsdc(data.reputationUsdc)}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>USDC</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              Permanent &amp; non-refundable. Every $1 counts as +1 vote ranking your comments higher.
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                setShowWithdraw(false);
                setShowCardOption(false);
                setFundError(null);
                setFundStatus(null);
                setFundingWallet((cur) => (cur === "reputation" ? null : "reputation"));
              }}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
            >
              {fundingWallet === "reputation" ? "Close" : "Fund Reputation"}
            </button>
          </div>
        </div>

        {/* 3. Tip Jar */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#222" }}>
              3. {dataSource === "l1" ? "Unified L1 Tip Jar" : "TopNews Tip Jar"}
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#ff6600", margin: "6px 0 4px" }}>
              {formatUsdc(data.tipJarUsdc)}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>USDC</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              {dataSource === "l1"
                ? "Unified L1 Tip Jar (1-click comment tips). Cannot be withdrawn."
                : "TopNews Tip Jar (Paid DMs & Story Bounties). Cannot be withdrawn."}
            </div>
            {dataSource === "l1" && legacyData && (
              <div
                style={{
                  marginTop: "6px",
                  padding: "4px 6px",
                  backgroundColor: "#fff8f0",
                  border: "1px solid #f2d5b3",
                  borderRadius: "4px",
                  fontSize: "10px",
                  color: "#6b3e00",
                  lineHeight: 1.35,
                }}
              >
                <strong>TopNews Tip Jar (Paid DMs &amp; Story Bounties):</strong>{" "}
                {formatUsdc(legacyData.tipJarUsdc)} USDC
              </div>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            <button
              type="button"
              onClick={() => {
                setShowWithdraw(false);
                setShowCardOption(false);
                setFundError(null);
                setFundStatus(null);
                if (fundingWallet === "tip_jar") {
                  setFundingWallet(null);
                } else {
                  setTipJarTarget(dataSource === "l1" ? "l1" : "topnews");
                  setFundingWallet("tip_jar");
                }
              }}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
            >
              {fundingWallet === "tip_jar" ? "Close" : "Fund Tip Jar"}
            </button>
          </div>
        </div>

        {/* 4. Karma Score */}
        <div style={cardStyle}>
          <div>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#222" }}>
              4. Karma Score
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#6b21a8", margin: "6px 0 4px" }}>
              {karmaScore.toLocaleString()}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>pts</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              Community points from upvotes on your stories &amp; comments. Non-monetary.
            </div>
          </div>
          <div>
            <Link
              to="/leaders"
              style={{
                display: "inline-block",
                fontSize: "11px",
                padding: "4px 10px",
                color: "#222",
                backgroundColor: "#f0f4f4",
                border: "1px solid #bbb",
                borderRadius: "3px",
                textDecoration: "none",
              }}
            >
              Leaderboard
            </Link>
          </div>
        </div>
      </div>

      {/* Tip Destination Setting */}
      <div
        style={{
          marginTop: "12px",
          padding: "10px 12px",
          backgroundColor: "#ffffff",
          border: "1px solid #d9d9d9",
          borderRadius: "6px",
          fontSize: "12px",
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: "6px", color: "#222" }}>
          Where should incoming USDC tips be sent?
          {destSavedMsg ? (
            <span style={{ marginLeft: "8px", color: "#0d7a4f", fontWeight: 400, fontSize: "11px" }}>
              ({destSavedMsg})
            </span>
          ) : null}
          {destError ? (
            <span style={{ marginLeft: "8px", color: "#c00", fontWeight: 400, fontSize: "11px" }}>
              ({destError})
            </span>
          ) : null}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", fontSize: "11px" }}>
          <label style={{ cursor: isL1FallbackToLegacy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest || isL1FallbackToLegacy}
              checked={data.tipDestination === "comment_earnings"}
              onChange={() => void handleTipDestinationChange("comment_earnings")}
            />
            Comment Earnings (withdrawable)
          </label>
          <label style={{ cursor: isL1FallbackToLegacy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest || isL1FallbackToLegacy}
              checked={data.tipDestination === "reputation"}
              onChange={() => void handleTipDestinationChange("reputation")}
            />
            Reputation Wallet (permanent, boosts comments)
          </label>
          <label style={{ cursor: isL1FallbackToLegacy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest || isL1FallbackToLegacy}
              checked={data.tipDestination === "tip_jar"}
              onChange={() => void handleTipDestinationChange("tip_jar")}
            />
            Tip Jar (spendable on tipping others)
          </label>
        </div>
      </div>

      {/* Funding Panel (Reputation Wallet or Tip Jar) */}
      {fundingWallet && (
        <div
          style={{
            marginTop: "12px",
            padding: "14px",
            backgroundColor: "#ffffff",
            border: "1px solid #053eff",
            borderRadius: "6px",
            fontSize: "12px",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "4px" }}>
            Fund{" "}
            {fundingWallet === "reputation"
              ? "Reputation Wallet"
              : isFundingTopNewsTipJar
                ? "TopNews Tip Jar (Paid DMs & Story Bounties)"
                : "Unified L1 Tip Jar (1-click comment tips)"}{" "}
            (USDC)
          </div>
          <div style={{ fontSize: "11px", color: "#666", marginBottom: "10px" }}>
            {fundingWallet === "reputation"
              ? "Reputation deposits are permanent and non-refundable. Every $1 USDC adds +1 vote to your comments."
              : isFundingTopNewsTipJar
                ? "Funds your TopNews Tip Jar for Paid DMs & Story Bounties (separate from the Unified L1 Tip Jar used for 1-click comment tips). Cannot be withdrawn."
                : "Funds your Unified L1 Tip Jar for 1-click comment tips across TopNews & Comment Protocol (cannot be withdrawn or spent on TopNews Paid DMs / Story Bounties)."}
          </div>

          {fundingWallet === "tip_jar" && dataSource === "l1" && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px",
                marginBottom: "10px",
                padding: "6px",
                backgroundColor: "#f5f8f8",
                border: "1px solid #d5dede",
                borderRadius: "4px",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setTipJarTarget("l1");
                  setFundError(null);
                  setFundStatus(null);
                  setManualTxHash("");
                }}
                style={{
                  flex: "1 1 200px",
                  fontSize: "11px",
                  padding: "6px 10px",
                  cursor: "pointer",
                  fontWeight: tipJarTarget === "l1" ? 700 : 400,
                  backgroundColor: tipJarTarget === "l1" ? "#053eff" : "#ffffff",
                  color: tipJarTarget === "l1" ? "#ffffff" : "#222",
                  border: tipJarTarget === "l1" ? "1px solid #053eff" : "1px solid #ccc",
                  borderRadius: "4px",
                  textAlign: "left",
                }}
              >
                Unified L1 Tip Jar (1-click comment tips)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTipJarTarget("topnews");
                  setFundError(null);
                  setFundStatus(null);
                  setManualTxHash("");
                }}
                style={{
                  flex: "1 1 200px",
                  fontSize: "11px",
                  padding: "6px 10px",
                  cursor: "pointer",
                  fontWeight: tipJarTarget === "topnews" ? 700 : 400,
                  backgroundColor: tipJarTarget === "topnews" ? "#ff6600" : "#ffffff",
                  color: tipJarTarget === "topnews" ? "#ffffff" : "#222",
                  border: tipJarTarget === "topnews" ? "1px solid #ff6600" : "1px solid #ccc",
                  borderRadius: "4px",
                  textAlign: "left",
                }}
              >
                Fund TopNews Tip Jar (for Paid DMs &amp; Bounties)
              </button>
            </div>
          )}

          {/* Amount input */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "10px" }}>
            <label style={{ fontSize: "11px", fontWeight: 600 }}>Amount (USDC):</label>
            <input
              type="number"
              min="0.01"
              step="any"
              value={fundAmount}
              onChange={(e) => setFundAmount(e.target.value)}
              style={{ width: "90px", padding: "4px 6px", fontSize: "12px" }}
              placeholder="10"
            />
            {[1, 5, 25, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setFundAmount(String(preset))}
                style={{ fontSize: "11px", padding: "3px 8px", cursor: "pointer" }}
              >
                ${preset}
              </button>
            ))}
          </div>

          {/* Crypto-first option (USDC SOL or USDC ETH) */}
          <div style={{ marginBottom: "8px" }}>
            <div style={{ fontSize: "11px", fontWeight: 600, marginBottom: "6px" }}>
              Pay with Crypto (Standard):
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
              <button
                type="button"
                onClick={() => setFundChain("solana")}
                style={{
                  fontSize: "11px",
                  padding: "5px 10px",
                  cursor: "pointer",
                  fontWeight: fundChain === "solana" ? 700 : 400,
                  backgroundColor: fundChain === "solana" ? "#053eff" : "#f5f5f5",
                  color: fundChain === "solana" ? "#fff" : "#222",
                  border: "1px solid #ccc",
                  borderRadius: "4px",
                }}
              >
                USDC (Solana)
              </button>
              <button
                type="button"
                onClick={() => setFundChain("ethereum")}
                style={{
                  fontSize: "11px",
                  padding: "5px 10px",
                  cursor: "pointer",
                  fontWeight: fundChain === "ethereum" ? 700 : 400,
                  backgroundColor: fundChain === "ethereum" ? "#053eff" : "#f5f5f5",
                  color: fundChain === "ethereum" ? "#fff" : "#222",
                  border: "1px solid #ccc",
                  borderRadius: "4px",
                }}
              >
                USDC (Ethereum)
              </button>
            </div>

            {activeTreasury ? (
              <div
                style={{
                  fontSize: "11px",
                  backgroundColor: "#f7f9f9",
                  border: "1px solid #e0e0e0",
                  borderRadius: "4px",
                  padding: "8px",
                  marginBottom: "8px",
                  wordBreak: "break-all",
                }}
              >
                <div style={{ color: "#555", marginBottom: "3px" }}>
                  {isFundingTopNewsTipJar
                    ? "TopNews Tip Jar (Paid DMs & Bounties)"
                    : dataSource === "l1"
                      ? "Unified L1"
                      : "TopNews"}{" "}
                  {fundChain === "solana" ? "Solana" : "Ethereum"} USDC Treasury:
                </div>
                <code>{activeTreasury}</code>{" "}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(activeTreasury);
                    setCopiedAddr(true);
                    if (copiedAddrTimerRef.current !== null) {
                      window.clearTimeout(copiedAddrTimerRef.current);
                    }
                    copiedAddrTimerRef.current = window.setTimeout(() => {
                      copiedAddrTimerRef.current = null;
                      setCopiedAddr(false);
                    }, 1800);
                  }}
                  style={{ fontSize: "10px", marginLeft: "6px", cursor: "pointer" }}
                >
                  {copiedAddr ? "Copied" : "Copy"}
                </button>
              </div>
            ) : (
              <div style={{ fontSize: "11px", color: "#828282", marginBottom: "8px" }}>
                Treasury address for {fundChain === "solana" ? "Solana" : "Ethereum"} USDC is pending
                server configuration.
              </div>
            )}

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                disabled={fundBusy || !activeTreasury || isFundingPausedByL1Outage}
                onClick={() => void handleSendUsdcFromWallet()}
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "6px 14px",
                  backgroundColor: isFundingTopNewsTipJar ? "#ff6600" : "#053eff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  cursor: fundBusy || !activeTreasury || isFundingPausedByL1Outage ? "not-allowed" : "pointer",
                  opacity: fundBusy || !activeTreasury || isFundingPausedByL1Outage ? 0.6 : 1,
                }}
              >
                {fundBusy
                  ? "Processing..."
                  : isFundingPausedByL1Outage
                    ? "Paused (L1 Offline)"
                    : `Send $${fundAmount || "0"} USDC (${fundChain === "solana" ? "SOL" : "ETH"})`}
              </button>
            </div>

            {/* Verify manual tx hash */}
            <div style={{ marginTop: "10px", display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                value={manualTxHash}
                onChange={(e) => setManualTxHash(e.target.value)}
                placeholder={`Or paste confirmed ${fundChain === "solana" ? "Solana signature" : "Ethereum 0x tx hash"}`}
                style={{ flex: "1 1 220px", fontSize: "11px", padding: "4px 6px" }}
              />
              <button
                type="button"
                disabled={fundBusy || !manualTxHash.trim() || isFundingPausedByL1Outage}
                onClick={() => void handleManualVerify()}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
              >
                Verify Tx
              </button>
            </div>
          </div>

          {/* Small subtle credit card link below crypto */}
          {activeFundingConfig?.cardEnabled && !isFundingPausedByL1Outage && (
            <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px solid #eee" }}>
              <button
                type="button"
                onClick={() => setShowCardOption((v) => !v)}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  fontSize: "10px",
                  color: "#828282",
                  textDecoration: "underline",
                  cursor: "pointer",
                  fontFamily: "Verdana, Geneva, sans-serif",
                }}
              >
                i would like to pay in credit card
              </button>

              {showCardOption && (
                <div style={{ marginTop: "8px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={fundBusy}
                    onClick={() => void handleCardCheckout()}
                    style={{ fontSize: "11px", padding: "5px 12px", cursor: "pointer" }}
                  >
                    {fundBusy ? "Starting checkout..." : `Continue with Credit Card ($${fundAmount || "0"})`}
                  </button>
                  <span style={{ fontSize: "10px", color: "#828282" }}>
                    Credits {fundingWallet === "reputation" ? "Reputation Wallet" : "Tip Jar"} in USDC equivalent
                  </span>
                </div>
              )}
            </div>
          )}

          {fundStatus && (
            <div style={{ marginTop: "8px", fontSize: "11px", color: "#0d7a4f" }}>{fundStatus}</div>
          )}
          {fundError && (
            <div style={{ marginTop: "8px", fontSize: "11px", color: "#c00" }}>{fundError}</div>
          )}
        </div>
      )}

      {/* Withdraw Panel (Comment Earnings ONLY) */}
      {showWithdraw && (
        <div
          style={{
            marginTop: "12px",
            padding: "14px",
            backgroundColor: "#ffffff",
            border: "1px solid #0d7a4f",
            borderRadius: "6px",
            fontSize: "12px",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "4px" }}>
            Withdraw Comment Earnings (USDC)
          </div>
          <div style={{ fontSize: "11px", color: "#666", marginBottom: "10px" }}>
            Available to withdraw: <strong>{formattedCommentEarnings} USDC</strong>.{" "}
            Minimum withdrawal: <strong>${effectiveMinWithdrawUsdc.toFixed(2)} USDC</strong>. (Reputation
            Wallet and Tip Jar balances cannot be withdrawn.)
          </div>
          {data.reserveLiquidity &&
            (() => {
              const chosenAvail =
                withdrawChain === "solana"
                  ? data.reserveLiquidity.solanaUsdc
                  : data.reserveLiquidity.ethereumUsdc;
              const altRail: UsdcChain = withdrawChain === "solana" ? "ethereum" : "solana";
              const altAvail =
                altRail === "solana"
                  ? data.reserveLiquidity.solanaUsdc
                  : data.reserveLiquidity.ethereumUsdc;
              if (chosenAvail <= 0 && altAvail > 0) {
                return (
                  <div
                    style={{
                      marginBottom: "8px",
                      padding: "6px 8px",
                      backgroundColor: "#fff8e6",
                      border: "1px solid #f0d58c",
                      borderRadius: "4px",
                      fontSize: "11px",
                      color: "#6b4f00",
                    }}
                  >
                    Liquid USDC reserves currently sit on{" "}
                    <strong>{altRail === "solana" ? "Solana" : "Ethereum"}</strong> (
                    {formatUsdc(altAvail)} available).{" "}
                    <button
                      type="button"
                      onClick={() => setWithdrawChain(altRail)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        color: "#053eff",
                        textDecoration: "underline",
                        cursor: "pointer",
                        fontSize: "11px",
                        fontWeight: 700,
                      }}
                    >
                      Switch to {altRail === "solana" ? "Solana USDC" : "Ethereum USDC"}
                    </button>
                  </div>
                );
              }
              return null;
            })()}

          <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxWidth: "440px" }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="number"
                min={effectiveMinWithdrawUsdc}
                step={dataSource === "l1" ? "any" : "0.01"}
                max={
                  dataSource === "l1" && data.commentEarningsMicroUsdc !== undefined
                    ? formatMicroUsdcForInput(data.commentEarningsMicroUsdc)
                    : data.commentEarningsUsdc
                }
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={`Min $${effectiveMinWithdrawUsdc.toFixed(2)} USDC`}
                style={{ width: "130px", padding: "4px 6px", fontSize: "12px" }}
              />
              <button
                type="button"
                onClick={() =>
                  setWithdrawAmount(
                    dataSource === "l1" && data.commentEarningsMicroUsdc !== undefined
                      ? formatMicroUsdcForInput(data.commentEarningsMicroUsdc)
                      : (Math.floor(data.commentEarningsUsdc * 100 + 1e-9) / 100).toFixed(2),
                  )
                }
                style={{ fontSize: "11px", padding: "3px 8px", cursor: "pointer" }}
              >
                Max
              </button>
              <select
                value={withdrawChain}
                onChange={(e) => setWithdrawChain(e.target.value as UsdcChain)}
                style={{ fontSize: "11px", padding: "4px 6px" }}
              >
                <option value="solana">USDC (Solana)</option>
                <option value="ethereum">USDC (Ethereum)</option>
              </select>
            </div>
            <input
              type="text"
              value={withdrawAddress}
              onChange={(e) => setWithdrawAddress(e.target.value)}
              placeholder={
                withdrawChain === "solana"
                  ? "Destination Solana USDC address"
                  : "Destination Ethereum (0x...) USDC address"
              }
              style={{ padding: "5px 8px", fontSize: "12px" }}
            />
            <div>
              <button
                type="button"
                disabled={withdrawBusy || !canSubmitWithdraw}
                onClick={() => void handleWithdraw()}
                style={{ fontSize: "12px", padding: "5px 12px", cursor: "pointer" }}
              >
                {withdrawBusy ? "Submitting..." : "Request USDC Withdrawal"}
              </button>
            </div>
          </div>

          {withdrawSuccess && (
            <div style={{ marginTop: "8px", fontSize: "11px", color: "#0d7a4f" }}>
              {withdrawSuccess}
            </div>
          )}
          {withdrawError && (
            <div style={{ marginTop: "8px", fontSize: "11px", color: "#c00" }}>
              {withdrawError}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Recent Activity */}
      {(data.ledger.length > 0 || data.withdrawals.length > 0) && (
        <div style={{ marginTop: "10px" }}>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            style={{
              background: "none",
              border: "none",
              padding: 0,
              fontSize: "11px",
              color: "#555",
              textDecoration: "underline",
              cursor: "pointer",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            {showHistory
              ? "Hide wallet history"
              : `Show wallet history (${data.ledger.length + data.withdrawals.length})`}
          </button>

          {showHistory && (
            <div
              style={{
                marginTop: "8px",
                backgroundColor: "#fff",
                border: "1px solid #ddd",
                borderRadius: "4px",
                padding: "8px",
                fontSize: "11px",
              }}
            >
              {data.ledger.map((row) => {
                const explorer = txExplorerHref(row.chain, row.txHash);
                return (
                  <div
                    key={row.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      padding: "4px 0",
                      borderBottom: "1px solid #f0f0f0",
                    }}
                  >
                    <span>
                      {row.isLegacy ? (
                        <span
                          style={{
                            display: "inline-block",
                            marginRight: "5px",
                            padding: "0 4px",
                            backgroundColor: "#fff8e6",
                            border: "1px solid #e6c677",
                            borderRadius: "3px",
                            fontSize: "9px",
                            fontWeight: 700,
                            color: "#6b4f00",
                          }}
                        >
                          Legacy
                        </span>
                      ) : null}
                      <strong>{row.wallet.replace("_", " ")}</strong> · {row.note || row.kind}
                      {explorer ? (
                        <>
                          {" "}
                          <a
                            href={explorer}
                            target="_blank"
                            rel="noreferrer noopener"
                            style={{ color: "#053eff", textDecoration: "underline", fontSize: "10px" }}
                          >
                            tx ↗
                          </a>
                        </>
                      ) : null}
                    </span>
                    <span style={{ color: row.amountUsdc >= 0 ? "#0d7a4f" : "#b00", whiteSpace: "nowrap" }}>
                      {row.amountUsdc >= 0 ? "+" : ""}
                      {formatUsdc(row.amountUsdc)}
                    </span>
                  </div>
                );
              })}
              {data.withdrawals.length > 0 && (
                <div style={{ marginTop: "8px", paddingTop: "6px", borderTop: "1px solid #ddd" }}>
                  <div style={{ fontWeight: 700, fontSize: "10px", color: "#555", marginBottom: "4px" }}>
                    Withdrawal Requests
                  </div>
                  {data.withdrawals.map((w) => {
                    const explorer = txExplorerHref(w.chain, w.payoutTxHash);
                    return (
                      <div
                        key={w.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          padding: "3px 0",
                          borderBottom: "1px solid #f5f5f5",
                          fontSize: "10px",
                        }}
                      >
                        <span>
                          {w.isLegacy ? (
                            <span
                              style={{
                                display: "inline-block",
                                marginRight: "5px",
                                padding: "0 4px",
                                backgroundColor: "#fff8e6",
                                border: "1px solid #e6c677",
                                borderRadius: "3px",
                                fontSize: "9px",
                                fontWeight: 700,
                                color: "#6b4f00",
                              }}
                            >
                              Legacy
                            </span>
                          ) : null}
                          <strong>{w.chain.toUpperCase()}</strong> → {shortAddress(w.destinationAddress, 8, 4)}{" "}
                          <span
                            style={{
                              color:
                                w.status === "completed"
                                  ? "#0d7a4f"
                                  : w.status === "rejected"
                                    ? "#c00"
                                    : "#a66",
                            }}
                          >
                            ({w.status})
                          </span>
                          {explorer ? (
                            <>
                              {" "}
                              <a
                                href={explorer}
                                target="_blank"
                                rel="noreferrer noopener"
                                style={{ color: "#053eff", textDecoration: "underline" }}
                              >
                                tx ↗
                              </a>
                            </>
                          ) : null}
                        </span>
                        <span style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                          {formatUsdc(w.amountUsdc)}
                        </span>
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
  );
};

export default UsdcWalletsPanel;
