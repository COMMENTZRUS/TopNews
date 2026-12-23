import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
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
import { fmtMicroUsdc, formatUsdc, parseUsdcMicro, shortAddress } from "../../lib/usdcFormat";
import {
  CANONICAL_ETHEREUM_USDC_CONTRACT,
  CANONICAL_SOLANA_USDC_MINT,
  createSplUsdcInstructionBuilders,
  selectSolanaWallet,
  sendEthereumUsdcTransfer,
  txExplorerHref,
} from "../../lib/usdcTransfers";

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

async function tryClaimSolanaSplitter(input: {
  token: string;
  poolFetcher: typeof apiFetch;
  splitterPath: string;
  solWallet: WalletLike | null;
  solAddr: string;
  confirmFailureFallback: string;
}): Promise<{ claimed: true; claimedUsdc: number; poolCount: number } | { claimed: false }> {
  if (!input.solAddr || typeof window === "undefined") {
    return { claimed: false };
  }
  const prepRes = await input
    .poolFetcher(`${input.splitterPath}?wallet=${encodeURIComponent(input.solAddr)}`, {
      token: input.token,
    })
    .catch(() => null);
  if (!prepRes?.ok) return { claimed: false };

  const prep = (await prepRes.json().catch(() => null)) as {
    enabled?: boolean;
    serializedTxBase64?: string | null;
    claimablePools?: Array<{ categoryKey?: string; topicKey?: string; splitterPda: string }>;
  } | null;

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

  await confirmSolanaSignatureHttp(connection, sig, "confirmed");
  const confRes = await input.poolFetcher(input.splitterPath, {
    method: "POST",
    token: input.token,
    json: {
      txSignature: sig,
      walletAddress: input.solAddr,
      splitterPdas: prep.claimablePools.map((p) => p.splitterPda),
    },
  });
  if (!confRes.ok) {
    throw new Error(await extractApiError(confRes, input.confirmFailureFallback));
  }
  const conf = (await confRes.json().catch(() => null)) as {
    claimedMicroUsdc?: string;
  } | null;
  const claimedUsdc = Number(safeBigInt(conf?.claimedMicroUsdc, 0n)) / 1_000_000;
  return {
    claimed: true,
    claimedUsdc,
    poolCount: prep.claimablePools.length,
  };
}

interface WalletsMePayload {
  username: string;
  karma?: number;
  commentEarningsUsdc: number;
  reputationUsdc: number;
  tipJarUsdc: number;
  accruedPrizePoolMicroUsdc?: string;
  accruedPrizePoolUsdc?: number;
  accruedPrizePoolCount?: number;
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

export const UsdcWalletsPanel: React.FC<{ karma?: number }> = ({ karma }) => {
  const { authenticated, login, linkWallet, getAccessToken } = usePrivy();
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

  // Legacy TopNews-API balance (shown ONLY if > $0 so pre-unification funds remain 100% claimable)
  const [legacyData, setLegacyData] = useState<WalletsMePayload | null>(null);
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [legacyMsg, setLegacyMsg] = useState<string | null>(null);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);
  const [legacyWithdrawAddr, setLegacyWithdrawAddr] = useState("");
  const [legacyWithdrawChain, setLegacyWithdrawChain] = useState<UsdcChain>("solana");

  const destSavedTimerRef = useRef<number | null>(null);
  const copiedAddrTimerRef = useRef<number | null>(null);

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
          const raw = (await l1Res.json()) as L1RawWalletsMeResponse;
          if (signal?.aborted) return;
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
            reputationUsdc:
              microUsdcStringToNumber(raw.reputationMicroUsdc) +
              (legacyPayload?.reputationUsdc ?? 0),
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
      const payload = (await res.json()) as WalletsMePayload;
      if (signal?.aborted) return;
      setDataSource("legacy");
      setData(payload);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setLoadError("Network error loading USDC wallets.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [authenticated, getAccessToken, username]);

  useEffect(() => {
    const controller = new AbortController();
    void loadWallets(controller.signal);
    return () => controller.abort();
  }, [loadWallets, username]);

  const isL1FallbackToLegacy = isUnifiedL1MoneyEnabled() && dataSource === "legacy";
  const effectiveMinWithdrawUsdc = dataSource === "l1" ? 1 : 5;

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
          const result = (await res.json()) as { creditedUsdc?: number; wallet?: string };
          if (controller.signal.aborted) return;
          setFundError(null);
          setFundStatus(
            `Credited ${formatUsdc(result.creditedUsdc ?? 0)} USDC to your ${
              result.wallet === "reputation" ? "Reputation Wallet" : "Tip Jar"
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
      setData((prev) => (prev ? { ...prev, tipDestination: next } : prev));
      setDestSavedMsg("Saved");
      if (destSavedTimerRef.current !== null) {
        window.clearTimeout(destSavedTimerRef.current);
      }
      destSavedTimerRef.current = window.setTimeout(() => {
        destSavedTimerRef.current = null;
        setDestSavedMsg(null);
      }, 2000);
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
  ) => {
    if (isL1FallbackToLegacy) {
      throw new Error(
        "Unified L1 wallet service is temporarily offline. Retry to reconnect before verifying deposits.",
      );
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const res =
      dataSource === "l1"
        ? await cpMoneyFetch("/api/wallets/me/fund/crypto", {
            method: "POST",
            token,
            json: { wallet, chain, txHash: txHash.trim() },
          })
        : await apiFetch("/wallets/me/fund/crypto", {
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
    setFundStatus(
      `Verified & credited ${formatUsdc(creditedDollars)} USDC to your ${
        wallet === "reputation" ? "Reputation Wallet" : "Tip Jar"
      }.`,
    );
    setManualTxHash("");
    await loadWallets();
  };

  const handleSendUsdcFromWallet = async () => {
    if (!fundingWallet || !data || fundBusy) return;
    if (isL1FallbackToLegacy) {
      setFundError(
        "Unified L1 wallet service is temporarily offline — funding is paused so deposits are never sent to a stale treasury. Click Retry above once L1 is back.",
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
        // Reputation purchases go 100% to TopNews Revenue Privy Server Wallet; Tip Jar goes to Reserve wallet.
        const treasury =
          fundingWallet === "reputation"
            ? data.config.revenueSolanaTreasury || data.config.solanaTreasury
            : data.config.solanaTreasury;
        if (!treasury) {
          throw new Error("Solana USDC treasury address is not configured yet.");
        }
        if (data.config.solanaUsdcMint !== CANONICAL_SOLANA_USDC_MINT) {
          throw new Error("Invalid Solana USDC mint configured on server.");
        }
        const solWallet = selectSolanaWallet(wallets);
        const fromAddress = solWallet?.address || solWallet?.walletAddress;
        const signTx = solanaSignTransactionFromWallet(solWallet);
        if (!fromAddress || !signTx) {
          linkWallet("solana-only");
          throw new Error("Connect or link a Solana wallet to send USDC.");
        }

        const rpcToken = await getAccessToken().catch(() => null);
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
        setFundStatus(`Sent Solana tx ${sig.slice(0, 12)}… confirming on-chain...`);
        await confirmSolanaSignatureHttp(connection, sig, "confirmed");
        await verifyCryptoDeposit(fundingWallet, "solana", sig);
      } else {
        const treasury =
          fundingWallet === "reputation"
            ? data.config.revenueEthereumTreasury || data.config.ethereumTreasury
            : data.config.ethereumTreasury;
        if (!treasury) {
          throw new Error("Ethereum USDC treasury address is not configured yet.");
        }
        if (
          data.config.ethereumUsdcContract.toLowerCase() !== CANONICAL_ETHEREUM_USDC_CONTRACT
        ) {
          throw new Error("Invalid Ethereum USDC contract configured on server.");
        }
        const txHash = await sendEthereumUsdcTransfer({
          recipientAddress: treasury,
          amountMicro: microUsdc,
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
      await verifyCryptoDeposit(fundingWallet, fundChain, manualTxHash);
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "Could not verify transaction.");
    } finally {
      setFundBusy(false);
    }
  };

  const handleCardCheckout = async () => {
    if (!fundingWallet || fundBusy || !data?.config?.cardEnabled || isL1FallbackToLegacy) return;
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
        data?.config?.cardOnrampUrl,
      );
      window.location.href = safeCheckoutUrl;
    } catch (err) {
      setFundError(err instanceof Error ? err.message : "Unable to start card checkout.");
    } finally {
      setFundBusy(false);
    }
  };

  const handleWithdraw = async () => {
    if (!data || withdrawBusy) return;
    setWithdrawError(null);
    setWithdrawSuccess(null);

    const amount = Number(withdrawAmount.trim());
    if (!Number.isFinite(amount) || amount < effectiveMinWithdrawUsdc) {
      setWithdrawError(`Minimum withdrawal is $${effectiveMinWithdrawUsdc.toFixed(2)} USDC.`);
      return;
    }
    if (amount > data.commentEarningsUsdc) {
      setWithdrawError("Amount exceeds your withdrawable Comment Earnings balance.");
      return;
    }
    const addrErr = await validateWithdrawDestination(withdrawChain, withdrawAddress);
    if (addrErr) {
      setWithdrawError(addrErr);
      return;
    }

    setWithdrawBusy(true);
    try {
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

  const handleCollectPrizeRewards = async () => {
    if (collectBusy) return;
    setCollectBusy(true);
    setCollectMsg(null);
    setCollectErr(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }

      // If on-chain Solana Multi-Splitter vaults have accrued payouts for this user,
      // prefer trustless self-claim directly from their pool splitter_vault PDAs.
      const useL1 = dataSource === "l1";
      const poolFetcher = useL1 ? cpMoneyFetch : apiFetch;
      const splitterPath = useL1 ? "/api/pools/claim/splitter" : "/pools/claim/splitter";
      const solWallet = selectSolanaWallet(wallets);
      const solAddr = solWallet?.address || solWallet?.walletAddress || "";
      const splitterClaim = await tryClaimSolanaSplitter({
        token,
        poolFetcher,
        splitterPath,
        solWallet,
        solAddr,
        confirmFailureFallback: "On-chain withdraw succeeded, confirmation failed.",
      });
      if (splitterClaim.claimed) {
        setCollectMsg(
          `Withdrew ${formatUsdc(splitterClaim.claimedUsdc)} USDC directly from ${splitterClaim.poolCount} on-chain Solana splitter ${
            splitterClaim.poolCount === 1 ? "vault" : "vaults"
          }!`,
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
      setCollectErr(err instanceof Error ? err.message : "Collection failed.");
    } finally {
      setCollectBusy(false);
    }
  };

  const legacyEarningsUsdc = legacyData?.commentEarningsUsdc ?? 0;
  const legacyTipJarUsdc = legacyData?.tipJarUsdc ?? 0;
  const legacyAccruedMicro = safeBigInt(legacyData?.accruedPrizePoolMicroUsdc, 0n);
  const legacyAccruedUsdc = Number(legacyAccruedMicro) / 1_000_000;
  const hasLegacyFunds =
    dataSource === "l1" &&
    (legacyEarningsUsdc > 0 || legacyTipJarUsdc > 0 || legacyAccruedMicro >= 10_000n);

  const handleCollectLegacyRewards = async () => {
    if (legacyBusy) return;
    setLegacyBusy(true);
    setLegacyMsg(null);
    setLegacyErr(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      // First check legacy TopNews Solana splitter (BMMHr7...) if user has a Solana wallet
      const solWallet = selectSolanaWallet(wallets);
      const solAddr = solWallet?.address || solWallet?.walletAddress || "";
      const splitterClaim = await tryClaimSolanaSplitter({
        token,
        poolFetcher: apiFetch,
        splitterPath: "/pools/claim/splitter",
        solWallet,
        solAddr,
        confirmFailureFallback: "Legacy splitter confirm failed.",
      });
      if (splitterClaim.claimed) {
        setLegacyMsg(
          `Withdrew ${formatUsdc(splitterClaim.claimedUsdc)} USDC from legacy on-chain splitter rewards to your Solana wallet!`,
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
      setLegacyErr(err instanceof Error ? err.message : "Legacy collection failed.");
    } finally {
      setLegacyBusy(false);
    }
  };

  const handleWithdrawLegacy = async () => {
    if (legacyBusy || legacyEarningsUsdc <= 0) return;
    setLegacyErr(null);
    setLegacyMsg(null);
    if (legacyEarningsUsdc < 5) {
      setLegacyErr("Minimum $5.00 USDC for legacy withdrawal.");
      return;
    }
    const addrErr = await validateWithdrawDestination(legacyWithdrawChain, legacyWithdrawAddr);
    if (addrErr) {
      setLegacyErr(addrErr);
      return;
    }
    setLegacyBusy(true);
    try {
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
      setLegacyBusy(false);
    }
  };

  const activeTreasury =
    fundChain === "solana"
      ? fundingWallet === "reputation"
        ? data.config.revenueSolanaTreasury || data.config.solanaTreasury
        : data.config.solanaTreasury
      : fundingWallet === "reputation"
        ? data.config.revenueEthereumTreasury || data.config.ethereumTreasury
        : data.config.ethereumTreasury;

  const accruedPrizeMicro = safeBigInt(data.accruedPrizePoolMicroUsdc, 0n);
  const accruedPrizeUsdc = Number(accruedPrizeMicro) / 1_000_000;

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
              <strong>{formatUsdc(legacyEarningsUsdc)} USDC earnings</strong>
            )}
            {legacyEarningsUsdc > 0 && legacyAccruedMicro >= 10_000n && " + "}
            {legacyAccruedMicro >= 10_000n && (
              <strong>{formatUsdc(legacyAccruedUsdc)} USDC accrued rewards</strong>
            )}
            {(legacyEarningsUsdc > 0 || legacyAccruedMicro >= 10_000n) &&
              legacyTipJarUsdc > 0 &&
              " + "}
            {legacyTipJarUsdc > 0 && (
              <strong>{formatUsdc(legacyTipJarUsdc)} USDC legacy Tip Jar</strong>
            )}
            {" "}on your pre-unification TopNews account.
            {legacyTipJarUsdc > 0 && (
              <span>
                {" "}
                Your legacy Tip Jar remains spendable on paid DMs and story bounties.
              </span>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            {legacyAccruedMicro >= 10_000n && (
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
            )}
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
                  {legacyBusy ? "Processing..." : `Withdraw ${formatUsdc(legacyEarningsUsdc)}`}
                </button>
              </>
            ) : legacyEarningsUsdc > 0 ? (
              <span style={{ fontSize: "10px", color: "#6b4f00", fontStyle: "italic" }}>
                Legacy withdrawals require at least $5.00 USDC (collect any accrued legacy rewards
                first to combine toward the $5.00 minimum).
              </span>
            ) : null}
          </div>
          {legacyMsg && (
            <div style={{ marginTop: "5px", color: "#0d7a4f", fontWeight: 600 }}>{legacyMsg}</div>
          )}
          {legacyErr && (
            <div style={{ marginTop: "5px", color: "#c00", fontWeight: 600 }}>{legacyErr}</div>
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
              {formatUsdc(data.commentEarningsUsdc)}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>USDC</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              Earned from tips &amp; daily board prize pools. Can be withdrawn to your USDC wallet.
            </div>
            {accruedPrizeMicro >= 10_000n ? (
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
                <strong>+{formatUsdc(accruedPrizeUsdc)} USDC</strong> daily prize pool rewards ready!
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
            ) : null}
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
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {accruedPrizeMicro >= 10_000n && (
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
            )}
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
              3. Tip Jar
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#ff6600", margin: "6px 0 4px" }}>
              {formatUsdc(data.tipJarUsdc)}{" "}
              <span style={{ fontSize: "11px", fontWeight: 400, color: "#666" }}>USDC</span>
            </div>
            <div style={{ fontSize: "11px", color: "#666", lineHeight: 1.4 }}>
              For tipping other users in USDC only. Cannot be withdrawn.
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
                setFundingWallet((cur) => (cur === "tip_jar" ? null : "tip_jar"));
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
            Fund {fundingWallet === "reputation" ? "Reputation Wallet" : "Tip Jar"} (USDC)
          </div>
          <div style={{ fontSize: "11px", color: "#666", marginBottom: "10px" }}>
            {fundingWallet === "reputation"
              ? "Reputation deposits are permanent and non-refundable. Every $1 USDC adds +1 vote to your comments."
              : "Tip Jar deposits can only be used to tip other users in USDC and cannot be withdrawn."}
          </div>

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
                  TopNews {fundChain === "solana" ? "Solana" : "Ethereum"} USDC Treasury:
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
                disabled={fundBusy || !activeTreasury || isL1FallbackToLegacy}
                onClick={() => void handleSendUsdcFromWallet()}
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "6px 14px",
                  backgroundColor: "#053eff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  cursor: fundBusy || !activeTreasury || isL1FallbackToLegacy ? "not-allowed" : "pointer",
                  opacity: fundBusy || !activeTreasury || isL1FallbackToLegacy ? 0.6 : 1,
                }}
              >
                {fundBusy
                  ? "Processing..."
                  : isL1FallbackToLegacy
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
                disabled={fundBusy || !manualTxHash.trim() || isL1FallbackToLegacy}
                onClick={() => void handleManualVerify()}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
              >
                Verify Tx
              </button>
            </div>
          </div>

          {/* Small subtle credit card link below crypto */}
          {data.config.cardEnabled && !isL1FallbackToLegacy && (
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
            Available to withdraw: <strong>{formatUsdc(data.commentEarningsUsdc)} USDC</strong>.{" "}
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
                step="0.01"
                max={data.commentEarningsUsdc}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={`Min $${effectiveMinWithdrawUsdc.toFixed(2)} USDC`}
                style={{ width: "130px", padding: "4px 6px", fontSize: "12px" }}
              />
              <button
                type="button"
                onClick={() =>
                  setWithdrawAmount(
                    (Math.floor(data.commentEarningsUsdc * 100 + 1e-9) / 100).toFixed(2),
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
                disabled={withdrawBusy || data.commentEarningsUsdc < effectiveMinWithdrawUsdc}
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
