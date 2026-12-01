import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import {
  confirmSolanaSignatureHttp,
  connectInjectedSolanaProvider,
  getInjectedSolanaProvider,
  getSolanaRpcEndpoint,
} from "../../lib/solanaRpc";
import { Og69Badge } from "../Og69Badge";

const CANONICAL_SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const CANONICAL_ETHEREUM_USDC_CONTRACT = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";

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
  me: {
    userId: string;
    username: string;
    poolAccruedMicroUsdc: string;
    poolCollectedMicroUsdc: string;
    globalAccruedMicroUsdc: string;
    myRank: number | null;
  } | null;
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

/** Minimal menu-bar format with cents: e.g. "15,000.00", "965.33", or "0.00" */
function fmtMinimalPoolAmount(microStr: string | bigint): string {
  const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
  const whole = raw / 1_000_000n;
  const cents = (raw % 1_000_000n) / 10_000n;
  const wholeFormatted = whole.toLocaleString("en-US");
  return `${wholeFormatted}.${cents.toString().padStart(2, "0")}`;
}

function parseUsdcMicro(input: string): bigint | null {
  const clean = input.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  try {
    const v = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
    return v >= 10_000n ? v : null;
  } catch {
    return null;
  }
}

function encodeErc20Transfer(toAddress: string, amountMicro: bigint): string {
  const addrHex = toAddress.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const amtHex = amountMicro.toString(16).padStart(64, "0");
  return `0xa9059cbb${addrHex}${amtHex}`;
}

function encodeSplTransferData(amountMicro: bigint): Uint8Array {
  const buf = new Uint8Array(9);
  buf[0] = 3; // SPL Token Program opcode 3 = Transfer
  let rem = amountMicro;
  for (let i = 0; i < 8; i++) {
    buf[1 + i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return buf;
}

type Props = {
  categoryKey: string;
  boardTitle: string;
};

export const BoardPrizePoolBar: React.FC<Props> = ({ categoryKey, boardTitle }) => {
  const { authenticated, getAccessToken, linkWallet } = usePrivy();
  const { wallets } = useWallets();

  const [data, setData] = useState<PoolDetailResponse | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [modalOpen, setModalOpen] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("donate") === "1";
    }
    return false;
  });
  const [modalTab, setModalTab] = useState<"donate" | "leaderboard">("donate");
  const [showManualVerify, setShowManualVerify] = useState(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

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

  const isSolWallet = (w: (typeof wallets)[number]) =>
    w.chainType === "solana" ||
    (!String(w.address || w.walletAddress || "").startsWith("0x") &&
      Boolean(w.address || w.walletAddress));
  const privySolWallet =
    wallets.find((w) => isSolWallet(w) && !w.isEmbedded) ?? wallets.find(isSolWallet);
  const privyEthWallet = wallets.find(
    (w) => w.chainType === "ethereum" || String(w.address || w.walletAddress || "").startsWith("0x"),
  );
  const activeSolAddress =
    injectedSolAddress || privySolWallet?.address || privySolWallet?.walletAddress || null;
  const activeEthAddress =
    injectedEthAddress || privyEthWallet?.address || privyEthWallet?.walletAddress || null;
  const activeChainAddress = donateChain === "solana" ? activeSolAddress : activeEthAddress;

  const shortAddr = (addr: string) =>
    addr.length > 12 ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : addr;

  const handleConnectWalletInModal = async () => {
    setDonateErr(null);
    setDonateMsg(null);
    setConnectBusy(true);
    try {
      if (donateChain === "solana") {
        const found = getInjectedSolanaProvider();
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
        const ethProvider = (
          window as unknown as {
            ethereum?: {
              request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
            };
          }
        ).ethereum;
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
      setDonateErr(err instanceof Error ? err.message : "Could not connect wallet.");
    } finally {
      setConnectBusy(false);
    }
  };

  const loadPool = useCallback(
    async (opts?: { forceFresh?: boolean }) => {
      try {
        const isGated = categoryKey === "a-rich-mans-news";
        const forceFresh = Boolean(opts?.forceFresh);

        // 1. Consume early inline HTML edge-pool prefetch on first paint when available.
        if (
          !forceFresh &&
          !isGated &&
          typeof window !== "undefined"
        ) {
          const win = window as Window & {
            __tnPrefetchPool?: { key: string; promise: Promise<PoolDetailResponse | null> };
          };
          if (win.__tnPrefetchPool?.key === categoryKey) {
            const early = win.__tnPrefetchPool;
            win.__tnPrefetchPool = undefined;
            const earlyJson = await early.promise.catch(() => null);
            if (earlyJson && earlyJson.pool) {
              setForbidden(false);
              setData(earlyJson);
              if (!authenticated) return;
            }
          }
        }

        // 2. Public unauthenticated reads hit the Vercel Edge-cached endpoint (~30ms globally).
        if (!forceFresh && !isGated && !authenticated && !import.meta.env.DEV) {
          const edgeRes = await fetch(
            `/api/edge-pool?cat=${encodeURIComponent(categoryKey)}`,
          );
          if (edgeRes.ok) {
            const edgeJson = (await edgeRes.json()) as PoolDetailResponse;
            if (edgeJson && edgeJson.pool) {
              setForbidden(false);
              setData(edgeJson);
              return;
            }
          }
        }

        const headers: Record<string, string> = {};
        if (authenticated) {
          const token = await getAccessToken().catch(() => null);
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch(`${getApiBase()}/pools/${encodeURIComponent(categoryKey)}`, {
          headers,
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) return;
        const json = (await res.json()) as PoolDetailResponse;
        setForbidden(false);
        setData(json);
      } catch {
        /* non-blocking: never disrupt feed rendering */
      }
    },
    [authenticated, getAccessToken, categoryKey],
  );

  useEffect(() => {
    void loadPool();
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadPool({ forceFresh: true });
    };
    const onFocus = () => void loadPool({ forceFresh: true });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadPool]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    if (modalTab === "donate") {
      window.setTimeout(() => {
        amountInputRef.current?.focus();
        amountInputRef.current?.select();
      }, 20);
    }
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, modalTab]);

  const verifyDonation = async (chain: PayoutChain, txHash: string) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (authenticated) {
      const token = await getAccessToken().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${getApiBase()}/pools/donate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ categoryKey, chain, txHash: txHash.trim() }),
    });
    const json = (await res.json().catch(() => null)) as {
      message?: string | string[];
      donation?: { poolMicroUsdc: string; protocolFeeMicroUsdc: string };
    } | null;
    if (!res.ok) {
      const msg = Array.isArray(json?.message) ? json?.message[0] : json?.message;
      throw new Error(msg || `Donation verification failed (${res.status})`);
    }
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

        const solWallet = privySolWallet;
        const fromAddress = solWallet?.address || solWallet?.walletAddress;
        const signTx = solanaSignTransactionFromWallet(solWallet);

        // Always prefer the installed browser Phantom/Solflare extension directly unless the user
        // specifically has only a Privy embedded wallet — this avoids Privy's external connector
        // ever redirecting to the Chrome Web Store on stale Wallet Standard sessions.
        const foundInjected = getInjectedSolanaProvider();
        const injected = foundInjected?.provider ?? null;

        let payerAddress: string | undefined = undefined;
        let useInjected = false;
        if (injected) {
          setDonateMsg(`Connecting ${foundInjected?.label || "Solana wallet"}...`);
          const connectedAddr =
            (await connectInjectedSolanaProvider(injected, false).catch(() => null)) ||
            injected.publicKey?.toBase58() ||
            injectedSolAddress ||
            undefined;
          if (connectedAddr) {
            payerAddress = connectedAddr;
            setInjectedSolAddress(connectedAddr);
            useInjected = true;
          }
        }
        if (!useInjected) {
          payerAddress = fromAddress;
          if (!payerAddress || !signTx) {
            if (injected) {
              setDonateMsg(`Connecting ${foundInjected?.label || "Solana wallet"}...`);
              const connectedAddr =
                (await connectInjectedSolanaProvider(injected, false).catch(() => null)) ||
                injected.publicKey?.toBase58() ||
                undefined;
              if (connectedAddr) {
                payerAddress = connectedAddr;
                setInjectedSolAddress(connectedAddr);
                useInjected = true;
              }
            } else {
              throw new Error(
                "Phantom / Solflare extension was not detected in this browser window. Unlock your extension and refresh, or use manual transfer below.",
              );
            }
          }
        }
        if (!payerAddress) throw new Error("Could not read Solana wallet address.");

        setDonateMsg("Preparing Solana USDC transaction...");
        const { Connection, PublicKey, Transaction, TransactionInstruction } = await import(
          "@solana/web3.js"
        );
        const connection = new Connection(getSolanaRpcEndpoint(), "confirmed");
        const fromPk = new PublicKey(payerAddress);
        const reservePk = new PublicKey(reserveAddr);
        const revenuePk = new PublicKey(revenueAddr || reserveAddr);
        const mintPk = new PublicKey(CANONICAL_SOLANA_USDC_MINT);
        const tokenProgramId = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
        const ataProgramId = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
        const systemProgramId = new PublicKey("11111111111111111111111111111111");

        const [fromAta] = PublicKey.findProgramAddressSync(
          [fromPk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
          ataProgramId,
        );
        const [reserveAta] = PublicKey.findProgramAddressSync(
          [reservePk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
          ataProgramId,
        );

        // Pre-flight check sender USDC balance BEFORE prompting Phantom so we never hand
        // Phantom/Blowfish a failing InsufficientFunds transaction.
        try {
          const balRes = await connection.getTokenAccountBalance(fromAta, "confirmed");
          const availMicro = BigInt(balRes?.value?.amount || "0");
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

        const poolShareBps = BigInt(pool.poolShareBps || 9650);
        const poolMicro = (totalMicro * poolShareBps) / 10_000n;
        const feeMicro = totalMicro - poolMicro;

        const makeCreateAtaIx = (ata: InstanceType<typeof PublicKey>, owner: InstanceType<typeof PublicKey>) =>
          new TransactionInstruction({
            programId: ataProgramId,
            keys: [
              { pubkey: fromPk, isSigner: true, isWritable: true },
              { pubkey: ata, isSigner: false, isWritable: true },
              { pubkey: owner, isSigner: false, isWritable: false },
              { pubkey: mintPk, isSigner: false, isWritable: false },
              { pubkey: systemProgramId, isSigner: false, isWritable: false },
              { pubkey: tokenProgramId, isSigner: false, isWritable: false },
            ],
            data: Buffer.from([1]),
          });

        const makeTransferIx = (destAta: InstanceType<typeof PublicKey>, amt: bigint) =>
          new TransactionInstruction({
            programId: tokenProgramId,
            keys: [
              { pubkey: fromAta, isSigner: false, isWritable: true },
              { pubkey: destAta, isSigner: false, isWritable: true },
              { pubkey: fromPk, isSigner: true, isWritable: false },
            ],
            data: Buffer.from(encodeSplTransferData(amt)),
          });

        const tx = new Transaction();
        if (revenueAddr && revenueAddr !== reserveAddr && feeMicro > 0n) {
          // Atomic 2-leg split in 1 tx: 96.5% -> Prize Pool Reserve + 3.5% -> TopNews Revenue
          const [revenueAta] = PublicKey.findProgramAddressSync(
            [revenuePk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
            ataProgramId,
          );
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
          // Prefer signAndSendTransaction first (Phantom's recommended method & Side Panel compatible).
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
        await confirmSolanaSignatureHttp(connection, sig, "finalized");
        await verifyDonation("solana", sig);
      } else {
        const ethReserve = pool.ethReserveAddress;
        if (!ethReserve || !/^0x[a-fA-F0-9]{40}$/.test(ethReserve)) {
          throw new Error("Ethereum prize pool reserve address is not configured yet.");
        }
        if (pool.ethereumUsdcContract.toLowerCase() !== CANONICAL_ETHEREUM_USDC_CONTRACT) {
          throw new Error("Invalid Ethereum USDC contract configured on server.");
        }
        const ethProvider = (
          window as unknown as {
            ethereum?: {
              request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
            };
          }
        ).ethereum;
        if (!ethProvider) {
          throw new Error(
            "No Ethereum browser wallet detected. Send USDC-ETH to the reserve address below and paste the tx hash.",
          );
        }
        const accounts = (await ethProvider.request({
          method: "eth_requestAccounts",
        })) as string[];
        const from = accounts?.[0];
        if (!from) throw new Error("No Ethereum account connected.");

        const chainId = String(
          (await ethProvider.request({ method: "eth_chainId" })) ?? "",
        ).toLowerCase();
        if (chainId !== "0x1") {
          await ethProvider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0x1" }],
          });
        }

        setDonateMsg("Approve the USDC transfer in your Ethereum wallet...");
        const txHash = (await ethProvider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from,
              to: CANONICAL_ETHEREUM_USDC_CONTRACT,
              data: encodeErc20Transfer(ethReserve, totalMicro),
              value: "0x0",
            },
          ],
        })) as string;

        setManualTxHash(txHash);
        setShowManualVerify(true);
        setDonateMsg(
          `Submitted Ethereum tx ${txHash.slice(0, 14)}… Once it reaches 12 confirmations (~2.5 min), click "Verify Tx" below to credit the pool.`,
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : typeof (err as { message?: unknown })?.message === "string"
              ? String((err as { message?: unknown }).message)
              : "Donation failed.";
      setDonateErr(msg || "Donation failed.");
    } finally {
      setDonateBusy(false);
    }
  };

  if (forbidden) return null;

  const pool = data?.pool ?? null;
  const leaderboard = data?.leaderboard ?? [];
  const recentDonations = data?.recentDonations ?? [];
  const me = data?.me ?? null;

  const totalMicro = BigInt(pool?.totalBalanceMicroUsdc || "0");
  const dailyMicro = BigInt(pool?.dailyPayoutMicroUsdc || "0");
  const topN = pool?.topN ?? 30;
  const perSlotMicro = dailyMicro / BigInt(Math.max(1, topN));
  const dailyBps = pool?.dailyDistributionBps ?? 100;
  const dailyPct = (dailyBps / 100).toFixed(dailyBps % 100 === 0 ? 0 : 2);
  const reserveAddr =
    donateChain === "solana" ? pool?.solanaReserveAddress ?? null : pool?.ethReserveAddress ?? null;

  const parsedInputMicro = parseUsdcMicro(donateAmount);
  const poolShareBps = BigInt(pool?.poolShareBps ?? 9650);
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
    setModalOpen(true);
    if (!data) void loadPool();
  };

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
                    {pool?.solanaSplitterPda && (pool.solanaVaultAta || pool.solanaSplitterPda) ? (
                      <>
                        {" · "}
                        <a
                          href={`https://solscan.io/account/${encodeURIComponent(pool.solanaVaultAta || pool.solanaSplitterPda)}`}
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
                    all 27 pools
                  </Link>
                </div>
              </div>

              {/* Donate view */}
              {modalTab === "donate" && (
                <div>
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
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <input
                        ref={amountInputRef}
                        id="tn-pool-donate-amount"
                        type="text"
                        inputMode="decimal"
                        value={donateAmount}
                        onChange={(e) => setDonateAmount(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !donateBusy && data) {
                            e.preventDefault();
                            void handleWalletDonate();
                          }
                        }}
                        placeholder="1,000"
                        style={{
                          flex: 1,
                          minWidth: 0,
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
                    disabled={donateBusy || !data}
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
                      cursor: donateBusy || !data ? "wait" : "pointer",
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    {!data
                      ? "Loading pool..."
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
                                setTimeout(() => setCopiedAddr(false), 1800);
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
                              disabled={donateBusy || !manualTxHash.trim()}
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
                    {pool && totalMicro < BigInt(pool.minActivationMicroUsdc || "1000000")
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
                    {me && BigInt(me.globalAccruedMicroUsdc) > 0n ? (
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
