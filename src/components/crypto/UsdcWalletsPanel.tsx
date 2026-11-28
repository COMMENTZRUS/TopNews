import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession, useWallets } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import {
  CANONICAL_SOLANA_SPLITTER_PROGRAM_ID,
  CANONICAL_SOLANA_USDC_MINT,
  confirmSolanaSignatureHttp,
  getSolanaRpcEndpoint,
  verifyPreparedSplitterClaimTx,
} from "../../lib/solanaRpc";

type WalletBucket = "comment_earnings" | "reputation" | "tip_jar";
type FundableWallet = "reputation" | "tip_jar";
type UsdcChain = "solana" | "ethereum";

interface WalletConfig {
  solanaTreasury: string | null;
  ethereumTreasury: string | null;
  revenueSolanaTreasury?: string | null;
  revenueEthereumTreasury?: string | null;
  solanaSplitterProgramId?: string | null;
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
}

interface WithdrawalEntry {
  id: string;
  amountUsdc: number;
  chain: string;
  destinationAddress: string;
  status: string;
  payoutTxHash?: string | null;
  createdAt: string;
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
    commentCount: number;
    freeCommentLimit: number;
    remainingFreeComments: number;
    depositedUsdc: number;
    requiredDepositUsdc: number;
  };
  tipDestination: WalletBucket;
  config: WalletConfig;
  ledger: LedgerEntry[];
  withdrawals: WithdrawalEntry[];
}

function formatUsdc(val: number): string {
  return `$${(Number.isFinite(val) ? val : 0).toFixed(2)}`;
}

function txExplorerHref(chain?: string | null, rawTxHash?: string | null): string | null {
  const raw = (rawTxHash || "").trim();
  if (!raw || raw.startsWith("stripe:")) return null;
  if (raw.startsWith("sol:")) {
    return `https://solscan.io/tx/${encodeURIComponent(raw.slice(4))}`;
  }
  if (raw.startsWith("eth:")) {
    return `https://etherscan.io/tx/${encodeURIComponent(raw.slice(4))}`;
  }
  if (chain === "ethereum" || /^0x[a-fA-F0-9]{64}$/.test(raw)) {
    return `https://etherscan.io/tx/${encodeURIComponent(raw)}`;
  }
  if (chain === "solana" || /^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(raw)) {
    return `https://solscan.io/tx/${encodeURIComponent(raw)}`;
  }
  return null;
}

const CANONICAL_ETHEREUM_USDC_CONTRACT = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const APPROVED_CHECKOUT_HOSTS = new Set([
  "checkout.stripe.com",
  "buy.stripe.com",
  "pay.coinbase.com",
  "global.transak.com",
  "buy.moonpay.com",
]);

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
  if (parsed.username || parsed.password) {
    throw new Error("Checkout URL must not contain embedded credentials.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!APPROVED_CHECKOUT_HOSTS.has(host)) {
    throw new Error("Untrusted credit card checkout redirect host.");
  }
  if (mode === "onramp") {
    if (!configuredOnrampUrl) {
      throw new Error("Card onramp URL is not configured.");
    }
    let allowedOnramp: URL;
    try {
      allowedOnramp = new URL(configuredOnrampUrl);
    } catch {
      throw new Error("Invalid configured card onramp URL.");
    }
    if (
      allowedOnramp.protocol !== "https:" ||
      Boolean(allowedOnramp.username || allowedOnramp.password) ||
      !APPROVED_CHECKOUT_HOSTS.has(allowedOnramp.hostname.toLowerCase()) ||
      parsed.origin !== allowedOnramp.origin ||
      parsed.pathname !== allowedOnramp.pathname
    ) {
      throw new Error("Untrusted credit card onramp redirect URL.");
    }
  }
  return parsed.toString();
}

export const UsdcWalletsPanel: React.FC<{ karma?: number }> = ({ karma }) => {
  const { authenticated, login, linkWallet, getAccessToken } = usePrivy();
  const { username } = useViewerSession();
  const { wallets } = useWallets();

  const [data, setData] = useState<WalletsMePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingDest, setSavingDest] = useState(false);
  const [destSavedMsg, setDestSavedMsg] = useState<string | null>(null);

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

  const loadWallets = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setLoading(false);
        return;
      }
      const res = await fetch(`${getApiBase()}/wallets/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setLoadError(err?.message || `Unable to load USDC wallets (${res.status})`);
        return;
      }
      const payload = (await res.json()) as WalletsMePayload;
      setData(payload);
    } catch {
      setLoadError("Network error loading USDC wallets.");
    } finally {
      setLoading(false);
    }
  }, [authenticated, getAccessToken]);

  useEffect(() => {
    void loadWallets();
  }, [loadWallets, username]);

  // Auto-confirm Stripe Checkout return if `?stripe_session_id=...` is in URL
  useEffect(() => {
    if (!authenticated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("stripe_session_id");
    if (!sessionId) return;

    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(`${getApiBase()}/wallets/me/fund/card-confirm`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ sessionId }),
        });
        if (res.ok) {
          const result = (await res.json()) as { creditedUsdc?: number; wallet?: string };
          setFundStatus(
            `Credited ${formatUsdc(result.creditedUsdc ?? 0)} USDC to your ${
              result.wallet === "reputation" ? "Reputation Wallet" : "Tip Jar"
            }.`,
          );
          await loadWallets();
        }
      } finally {
        params.delete("stripe_session_id");
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
        window.history.replaceState({}, "", cleanUrl);
      }
    })();
  }, [authenticated, getAccessToken, loadWallets]);

  const handleTipDestinationChange = async (next: WalletBucket) => {
    setSavingDest(true);
    setDestSavedMsg(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await fetch(`${getApiBase()}/wallets/me/tip-destination`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ tipDestination: next }),
      });
      if (res.ok) {
        setData((prev) => (prev ? { ...prev, tipDestination: next } : prev));
        setDestSavedMsg("Saved");
        setTimeout(() => setDestSavedMsg(null), 2000);
      }
    } finally {
      setSavingDest(false);
    }
  };

  const verifyCryptoDeposit = async (
    wallet: FundableWallet,
    chain: UsdcChain,
    txHash: string,
  ) => {
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const res = await fetch(`${getApiBase()}/wallets/me/fund/crypto`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ wallet, chain, txHash: txHash.trim() }),
    });
    const payload = (await res.json().catch(() => null)) as {
      creditedUsdc?: number;
      message?: string | string[];
    } | null;
    if (!res.ok) {
      const msg = Array.isArray(payload?.message) ? payload.message[0] : payload?.message;
      throw new Error(msg || `Verification failed (${res.status})`);
    }
    setFundStatus(
      `Verified & credited ${formatUsdc(payload?.creditedUsdc ?? 0)} USDC to your ${
        wallet === "reputation" ? "Reputation Wallet" : "Tip Jar"
      }.`,
    );
    setManualTxHash("");
    await loadWallets();
  };

  const handleSendUsdcFromWallet = async () => {
    if (!fundingWallet || !data || fundBusy) return;
    setFundError(null);
    setFundStatus(null);

    const amount = Number(fundAmount.trim());
    if (!Number.isFinite(amount) || amount < 0.01) {
      setFundError("Enter a valid USDC amount (minimum $0.01).");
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
        const solWallet = wallets.find((w) => w.chainType === "solana");
        const fromAddress = solWallet?.address || solWallet?.walletAddress;
        const signTx = solanaSignTransactionFromWallet(solWallet);
        if (!fromAddress || !signTx) {
          linkWallet();
          throw new Error("Connect or link a Solana wallet to send USDC.");
        }

        const { Connection, PublicKey, Transaction, TransactionInstruction } = await import(
          "@solana/web3.js"
        );
        const connection = new Connection(getSolanaRpcEndpoint(), "confirmed");
        const fromPk = new PublicKey(fromAddress);
        const toPk = new PublicKey(treasury);
        const mintPk = new PublicKey(CANONICAL_SOLANA_USDC_MINT);
        const tokenProgramId = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
        const ataProgramId = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
        const systemProgramId = new PublicKey("11111111111111111111111111111111");

        const [fromAta] = PublicKey.findProgramAddressSync(
          [fromPk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
          ataProgramId,
        );
        const [toAta] = PublicKey.findProgramAddressSync(
          [toPk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
          ataProgramId,
        );
        const microUsdc = BigInt(Math.round(amount * 1_000_000));

        // Associated Token Account Program opcode 1 = CreateIdempotent
        const createToAtaIx = new TransactionInstruction({
          programId: ataProgramId,
          keys: [
            { pubkey: fromPk, isSigner: true, isWritable: true },
            { pubkey: toAta, isSigner: false, isWritable: true },
            { pubkey: toPk, isSigner: false, isWritable: false },
            { pubkey: mintPk, isSigner: false, isWritable: false },
            { pubkey: systemProgramId, isSigner: false, isWritable: false },
            { pubkey: tokenProgramId, isSigner: false, isWritable: false },
          ],
          data: Buffer.from([1]),
        });

        // SPL Token Program opcode 3 = Transfer (u64 LE amount)
        const transferData = Buffer.alloc(9);
        transferData[0] = 3;
        let rem = microUsdc;
        for (let i = 0; i < 8; i++) {
          transferData[1 + i] = Number(rem & 0xffn);
          rem >>= 8n;
        }
        const transferIx = new TransactionInstruction({
          programId: tokenProgramId,
          keys: [
            { pubkey: fromAta, isSigner: false, isWritable: true },
            { pubkey: toAta, isSigner: false, isWritable: true },
            { pubkey: fromPk, isSigner: true, isWritable: false },
          ],
          data: transferData,
        });

        const tx = new Transaction();
        tx.add(createToAtaIx, transferIx);
        const { blockhash } = await connection.getLatestBlockhash("confirmed");
        tx.recentBlockhash = blockhash;
        tx.feePayer = fromPk;

        setFundStatus("Approve the USDC transfer in your Solana wallet...");
        const signed = await signTx(tx);
        const sig = await connection.sendRawTransaction(signed.serialize());
        setFundStatus("Confirming Solana USDC transaction...");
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
        if (!/^0x[a-fA-F0-9]{40}$/.test(treasury)) {
          throw new Error("Invalid Ethereum USDC treasury address.");
        }
        if (
          data.config.ethereumUsdcContract.toLowerCase() !== CANONICAL_ETHEREUM_USDC_CONTRACT
        ) {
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
            "No Ethereum browser wallet detected. Send USDC to the address below and paste the tx hash.",
          );
        }
        const accounts = (await ethProvider.request({
          method: "eth_requestAccounts",
        })) as string[];
        const from = accounts?.[0];
        if (!from) throw new Error("No Ethereum account connected.");

        const currentChainId = String(
          (await ethProvider.request({ method: "eth_chainId" })) ?? "",
        ).toLowerCase();
        if (currentChainId !== "0x1") {
          try {
            await ethProvider.request({
              method: "wallet_switchEthereumChain",
              params: [{ chainId: "0x1" }],
            });
          } catch {
            throw new Error(
              "Please switch your Ethereum wallet to Ethereum Mainnet (chain 0x1) to send USDC.",
            );
          }
          const switchedChainId = String(
            (await ethProvider.request({ method: "eth_chainId" })) ?? "",
          ).toLowerCase();
          if (switchedChainId !== "0x1") {
            throw new Error("Ethereum Mainnet (chain 0x1) is required to send USDC.");
          }
        }

        const microUsdc = BigInt(Math.round(amount * 1_000_000));
        const toPadded = treasury.toLowerCase().replace(/^0x/, "").padStart(64, "0");
        const amtPadded = microUsdc.toString(16).padStart(64, "0");
        const callData = `0xa9059cbb${toPadded}${amtPadded}`;

        setFundStatus("Approve the USDC transfer in your Ethereum wallet...");
        const txHash = (await ethProvider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from,
              to: CANONICAL_ETHEREUM_USDC_CONTRACT,
              data: callData,
            },
          ],
        })) as string;

        setManualTxHash(txHash);
        setFundStatus(
          "Transaction sent! Waiting a few seconds for confirmation, then verifying...",
        );
        await new Promise((r) => setTimeout(r, 8000));
        await verifyCryptoDeposit(fundingWallet, "ethereum", txHash);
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
    if (!fundingWallet || fundBusy) return;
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
      const res = await fetch(`${getApiBase()}/wallets/me/fund/card-checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ wallet: fundingWallet, amountUsdc: amount }),
      });
      const payload = (await res.json().catch(() => null)) as {
        checkoutUrl?: string;
        mode?: string;
        message?: string | string[];
      } | null;
      if (!res.ok || !payload?.checkoutUrl) {
        const msg = Array.isArray(payload?.message) ? payload.message[0] : payload?.message;
        throw new Error(msg || "Credit card checkout is not available right now.");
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
    if (!Number.isFinite(amount) || amount < 0.01) {
      setWithdrawError("Enter a valid USDC amount.");
      return;
    }
    if (amount > data.commentEarningsUsdc) {
      setWithdrawError("Amount exceeds your withdrawable Comment Earnings balance.");
      return;
    }
    if (!withdrawAddress.trim()) {
      setWithdrawError("Enter your destination USDC wallet address.");
      return;
    }

    setWithdrawBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await fetch(`${getApiBase()}/wallets/me/withdraw`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amountUsdc: amount,
          chain: withdrawChain,
          destinationAddress: withdrawAddress.trim(),
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        message?: string | string[];
      } | null;
      if (!res.ok) {
        const msg = Array.isArray(payload?.message) ? payload.message[0] : payload?.message;
        throw new Error(msg || `Withdrawal request failed (${res.status})`);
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

  // Auto-open the $1 USDC funding drawer when redirected from the 100-comment human verification gate
  useEffect(() => {
    if (typeof window === "undefined" || !data) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("verifyHuman") === "1" && !data.humanVerification?.verified) {
      setFundingWallet("reputation");
      setFundAmount("1");
      setShowWithdraw(false);
    }
  }, [data]);

  if (!authenticated) return null;
  if (loading) {
    return (
      <div style={{ margin: "14px 0", fontSize: "12px", color: "#828282" }}>
        Loading USDC wallets...
      </div>
    );
  }
  if (loadError || !data) {
    return (
      <div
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
      // prefer trustless self-claim directly from their category splitter_vault PDAs.
      const solWallet = wallets.find((w) => w.chainType === "solana") ?? null;
      const solAddr = solWallet?.address || solWallet?.walletAddress || "";
      if (solAddr && typeof window !== "undefined") {
        const prepRes = await fetch(
          `${getApiBase()}/pools/claim/splitter?wallet=${encodeURIComponent(solAddr)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        ).catch(() => null);
        if (prepRes?.ok) {
          const prep = (await prepRes.json().catch(() => null)) as {
            enabled?: boolean;
            programId?: string | null;
            serializedTxBase64?: string | null;
            claimablePools?: Array<{ categoryKey: string; splitterPda: string }>;
          } | null;
          if (prep?.enabled && prep.serializedTxBase64 && prep.claimablePools?.length) {
            const configuredProgramId = data.config.solanaSplitterProgramId?.trim() || "";
            const expectedSplitterProgramId =
              configuredProgramId || CANONICAL_SOLANA_SPLITTER_PROGRAM_ID;
            if (
              expectedSplitterProgramId !== CANONICAL_SOLANA_SPLITTER_PROGRAM_ID &&
              expectedSplitterProgramId !== configuredProgramId
            ) {
              throw new Error("Untrusted Solana splitter program ID.");
            }
            if (prep.programId && prep.programId.trim() !== expectedSplitterProgramId) {
              throw new Error(
                "Prepared splitter claim transaction returned an unexpected program ID.",
              );
            }

            const { Connection, Transaction } = await import("@solana/web3.js");
            const connection = new Connection(getSolanaRpcEndpoint(), "confirmed");
            const raw = Uint8Array.from(atob(prep.serializedTxBase64), (c) => c.charCodeAt(0));
            const tx = Transaction.from(raw);
            verifyPreparedSplitterClaimTx(
              tx,
              solAddr,
              expectedSplitterProgramId,
              prep.claimablePools.map((p) => p.splitterPda),
            );
            const signTx = solanaSignTransactionFromWallet(solWallet);
            const win = window as unknown as {
              phantom?: {
                solana?: {
                  publicKey?: { toBase58(): string };
                  connect?: () => Promise<boolean | { publicKey?: { toBase58(): string } }>;
                  signAndSendTransaction: (t: unknown) => Promise<{ signature: string } | string>;
                };
              };
            };
            let sig: string;
            if (signTx) {
              const signed = await signTx(tx);
              sig = await connection.sendRawTransaction(signed.serialize());
            } else if (win.phantom?.solana) {
              const phantom = win.phantom.solana;
              let connectedAddr = phantom.publicKey?.toBase58() ?? null;
              if (!connectedAddr && phantom.connect) {
                const connRes = await phantom.connect();
                connectedAddr =
                  (typeof connRes === "object" && connRes !== null && "publicKey" in connRes
                    ? connRes.publicKey?.toBase58()
                    : undefined) ??
                  phantom.publicKey?.toBase58() ??
                  null;
              }
              if (!connectedAddr || connectedAddr !== solAddr) {
                throw new Error(
                  `Connected Phantom account (${connectedAddr ? `${connectedAddr.slice(0, 4)}…${connectedAddr.slice(-4)}` : "none"}) does not match expected Solana wallet (${solAddr.slice(0, 4)}…${solAddr.slice(-4)}). Switch accounts in Phantom and try again.`,
                );
              }
              const sent = await phantom.signAndSendTransaction(tx);
              sig = typeof sent === "string" ? sent : sent.signature;
            } else {
              throw new Error(
                "Connect Phantom or your Privy Solana wallet to claim directly from on-chain splitter vaults.",
              );
            }
            await confirmSolanaSignatureHttp(connection, sig, "confirmed");
            const confRes = await fetch(`${getApiBase()}/pools/claim/splitter`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                txSignature: sig,
                walletAddress: solAddr,
                splitterPdas: prep.claimablePools.map((p) => p.splitterPda),
              }),
            });
            const conf = (await confRes.json().catch(() => null)) as {
              claimedMicroUsdc?: string;
              message?: string | string[];
            } | null;
            if (!confRes.ok) {
              const msg = Array.isArray(conf?.message) ? conf?.message[0] : conf?.message;
              throw new Error(msg || "On-chain withdraw succeeded, confirmation failed.");
            }
            const claimedUsdc = Number(BigInt(conf?.claimedMicroUsdc || "0")) / 1_000_000;
            setCollectMsg(
              `Withdrew ${formatUsdc(claimedUsdc)} USDC directly from ${prep.claimablePools.length} on-chain Solana splitter ${
                prep.claimablePools.length === 1 ? "vault" : "vaults"
              }!`,
            );
            await loadWallets();
            return;
          }
        }
      }

      const res = await fetch(`${getApiBase()}/pools/collect`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as {
        collectedUsdc?: number;
        message?: string | string[];
      } | null;
      if (!res.ok) {
        const msg = Array.isArray(json?.message) ? json?.message[0] : json?.message;
        throw new Error(msg || `Could not collect prize pool rewards (${res.status})`);
      }
      setCollectMsg(`Collected ${formatUsdc(json?.collectedUsdc ?? 0)} USDC into Comment Earnings!`);
      await loadWallets();
    } catch (err) {
      setCollectErr(err instanceof Error ? err.message : "Collection failed.");
    } finally {
      setCollectBusy(false);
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

  const accruedPrizeMicro = BigInt(data.accruedPrizePoolMicroUsdc || "0");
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
        {data.humanVerification && (
          data.humanVerification.verified ? (
            <span
              style={{
                fontSize: "10px",
                fontWeight: 700,
                color: "#0d7a4f",
                backgroundColor: "#e6f5ee",
                border: "1px solid #a7dfc4",
                borderRadius: "4px",
                padding: "3px 8px",
              }}
            >
              ✓ Human Verified (Unlimited Comments)
            </span>
          ) : (
            <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "6px", fontSize: "10px", color: "#555" }}>
              <span>
                Human Verification:{" "}
                <strong>
                  {data.humanVerification.commentCount}/{data.humanVerification.freeCommentLimit}
                </strong>{" "}
                free comments used · Add <strong>$1.00 USDC</strong> for unlimited commenting
              </span>
              <button
                type="button"
                onClick={() => {
                  setFundingWallet("reputation");
                  setFundAmount("1");
                  setShowWithdraw(false);
                  setFundError(null);
                  setFundStatus(null);
                }}
                style={{
                  backgroundColor: "#053eff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "3px",
                  padding: "3px 8px",
                  fontSize: "10px",
                  fontWeight: 700,
                  cursor: "pointer",
                  fontFamily: "Verdana, Geneva, sans-serif",
                }}
              >
                Verify Human ($1 USDC)
              </button>
            </div>
          )
        )}
      </div>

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
            {accruedPrizeMicro > 0n && (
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
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", fontSize: "11px" }}>
          <label style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest}
              checked={data.tipDestination === "comment_earnings"}
              onChange={() => void handleTipDestinationChange("comment_earnings")}
            />
            Comment Earnings (withdrawable)
          </label>
          <label style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest}
              checked={data.tipDestination === "reputation"}
              onChange={() => void handleTipDestinationChange("reputation")}
            />
            Reputation Wallet (permanent, boosts comments)
          </label>
          <label style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <input
              type="radio"
              name="tipDestination"
              disabled={savingDest}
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
                    setTimeout(() => setCopiedAddr(false), 1800);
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
                disabled={fundBusy || !activeTreasury}
                onClick={() => void handleSendUsdcFromWallet()}
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  padding: "6px 14px",
                  backgroundColor: "#053eff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  cursor: fundBusy || !activeTreasury ? "not-allowed" : "pointer",
                  opacity: fundBusy || !activeTreasury ? 0.6 : 1,
                }}
              >
                {fundBusy
                  ? "Processing..."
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
                disabled={fundBusy || !manualTxHash.trim()}
                onClick={() => void handleManualVerify()}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
              >
                Verify Tx
              </button>
            </div>
          </div>

          {/* Small subtle credit card link below crypto */}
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
            Available to withdraw: <strong>{formatUsdc(data.commentEarningsUsdc)} USDC</strong>.
            (Reputation Wallet and Tip Jar balances cannot be withdrawn.)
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
                min="0.01"
                step="0.01"
                max={data.commentEarningsUsdc}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder="Amount (USDC)"
                style={{ width: "130px", padding: "4px 6px", fontSize: "12px" }}
              />
              <button
                type="button"
                onClick={() => setWithdrawAmount(data.commentEarningsUsdc.toFixed(2))}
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
                disabled={withdrawBusy || data.commentEarningsUsdc < 0.01}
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
            {showHistory ? "Hide wallet history" : `Show wallet history (${data.ledger.length})`}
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
                          <strong>{w.chain.toUpperCase()}</strong> → {w.destinationAddress.slice(0, 8)}…{" "}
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
