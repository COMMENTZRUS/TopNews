import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import { Og69Badge } from "../Og69Badge";

const SOLANA_RPC =
  (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim() ||
  "https://api.mainnet-beta.solana.com";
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
  const [activeTab, setActiveTab] = useState<"none" | "donate" | "leaderboard">(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("donate") === "1") return "donate";
    }
    return "none";
  });

  const [donateChain, setDonateChain] = useState<PayoutChain>("solana");
  const [donateAmount, setDonateAmount] = useState("25");
  const [manualTxHash, setManualTxHash] = useState("");
  const [donateBusy, setDonateBusy] = useState(false);
  const [donateMsg, setDonateMsg] = useState<string | null>(null);
  const [donateErr, setDonateErr] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const loadPool = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (authenticated) {
        const token = await getAccessToken().catch(() => null);
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`${getApiBase()}/pools/${encodeURIComponent(categoryKey)}`, {
        headers,
      });
      if (!res.ok) return;
      const json = (await res.json()) as PoolDetailResponse;
      setData(json);
    } catch {
      /* non-blocking: never disrupt feed rendering */
    }
  }, [authenticated, getAccessToken, categoryKey]);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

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
      : "97%";
    const feeCredited = json?.donation?.protocolFeeMicroUsdc
      ? fmtMicroUsdc(json.donation.protocolFeeMicroUsdc)
      : "3%";
    setDonateMsg(
      `Verified on-chain! Added ${poolCredited} USDC to the ${boardTitle} prize pool (${feeCredited} protocol fee).`,
    );
    setManualTxHash("");
    await loadPool();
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

        const solWallet = wallets.find((w) => w.chainType === "solana") ?? wallets[0];
        const fromAddress = solWallet?.address || solWallet?.walletAddress;
        const signTx = solanaSignTransactionFromWallet(solWallet);

        // Fallback to direct injected Phantom/Solflare when not signed in
        const win = window as unknown as {
          phantom?: {
            solana?: {
              connect: () => Promise<{ publicKey?: { toBase58(): string } }>;
              publicKey?: { toBase58(): string };
              signAndSendTransaction: (
                tx: import("@solana/web3.js").Transaction,
              ) => Promise<{ signature: string } | string>;
            };
          };
          solana?: {
            connect: () => Promise<{ publicKey?: { toBase58(): string } }>;
            publicKey?: { toBase58(): string };
            signAndSendTransaction: (
              tx: import("@solana/web3.js").Transaction,
            ) => Promise<{ signature: string } | string>;
          };
        };
        const injected = win.phantom?.solana ?? win.solana;

        let payerAddress = fromAddress;
        let useInjected = false;
        if (!payerAddress || !signTx) {
          if (injected) {
            const connRes = await injected.connect();
            payerAddress = connRes?.publicKey?.toBase58() ?? injected.publicKey?.toBase58();
            useInjected = true;
          } else {
            if (authenticated) linkWallet();
            throw new Error(
              "Connect Phantom/Solflare or send USDC-SOL directly to the reserve address below and verify the signature.",
            );
          }
        }
        if (!payerAddress) throw new Error("Could not read Solana wallet address.");

        const { Connection, PublicKey, Transaction, TransactionInstruction } = await import(
          "@solana/web3.js"
        );
        const connection = new Connection(SOLANA_RPC, "confirmed");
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

        const poolShareBps = BigInt(pool.poolShareBps || 9700);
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
          // Atomic 2-leg split in 1 tx: 97% -> Prize Pool Reserve + 3% -> TopNews Revenue
          const [revenueAta] = PublicKey.findProgramAddressSync(
            [revenuePk.toBuffer(), tokenProgramId.toBuffer(), mintPk.toBuffer()],
            ataProgramId,
          );
          tx.add(
            makeCreateAtaIx(reserveAta, reservePk),
            makeTransferIx(reserveAta, poolMicro),
            makeCreateAtaIx(revenueAta, revenuePk),
            makeTransferIx(revenueAta, feeMicro),
          );
        } else {
          tx.add(makeCreateAtaIx(reserveAta, reservePk), makeTransferIx(reserveAta, totalMicro));
        }

        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        tx.recentBlockhash = blockhash;
        tx.feePayer = fromPk;

        setDonateMsg("Approve the USDC prize pool donation in your Solana wallet...");
        let sig: string;
        if (useInjected && injected) {
          const res = await injected.signAndSendTransaction(tx);
          sig = typeof res === "string" ? res : res.signature;
        } else if (signTx) {
          const signed = await signTx(tx);
          sig = await connection.sendRawTransaction(signed.serialize());
        } else {
          throw new Error("Solana wallet signer unavailable.");
        }

        setManualTxHash(sig);
        setDonateMsg(`Sent Solana tx ${sig.slice(0, 12)}… waiting for finalization...`);
        await connection.confirmTransaction(
          { signature: sig, blockhash, lastValidBlockHeight },
          "finalized",
        );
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
        setDonateMsg(
          `Submitted Ethereum tx ${txHash.slice(0, 14)}… Once it reaches 12 confirmations (~2.5 min), click "Verify Tx" below to credit the pool.`,
        );
      }
    } catch (err) {
      setDonateErr(err instanceof Error ? err.message : "Donation failed.");
    } finally {
      setDonateBusy(false);
    }
  };

  if (!data) return null;

  const { pool, leaderboard, recentDonations, me } = data;
  const totalMicro = BigInt(pool.totalBalanceMicroUsdc || "0");
  const dailyMicro = BigInt(pool.dailyPayoutMicroUsdc || "0");
  const perSlotMicro = dailyMicro / BigInt(Math.max(1, pool.topN));
  const dailyPct = (pool.dailyDistributionBps / 100).toFixed(
    pool.dailyDistributionBps % 100 === 0 ? 0 : 2,
  );
  const reserveAddr =
    donateChain === "solana" ? pool.solanaReserveAddress : pool.ethReserveAddress;

  return (
    <div
      style={{
        backgroundColor: "#eef3f3",
        borderBottom: "1px solid #d5dede",
        padding: "6px 10px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "11px",
        color: "#222",
      }}
    >
      {/* Compact single-row HN prize pool strip */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
          <span style={{ fontWeight: 700, color: "#0d7a4f" }}>
            💰 {fmtMicroUsdc(totalMicro)} USDC Prize Pool
          </span>
          <span style={{ color: "#555" }}>
            · <strong>{dailyPct}%/day</strong> ({fmtMicroUsdc(dailyMicro)}/day) →{" "}
            <strong>Top {pool.topN}</strong> commenters
          </span>
          <span style={{ color: "#777", fontSize: "10px" }}>
            (SOL {fmtMicroUsdc(pool.solanaBalanceMicroUsdc)} · ETH {fmtMicroUsdc(pool.ethBalanceMicroUsdc)})
          </span>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            onClick={() => setActiveTab((t) => (t === "donate" ? "none" : "donate"))}
            style={{
              backgroundColor: "#0d7a4f",
              color: "#fff",
              border: "none",
              borderRadius: "3px",
              padding: "3px 9px",
              fontSize: "11px",
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            + Donate USDC
          </button>
          <button
            type="button"
            onClick={() => setActiveTab((t) => (t === "leaderboard" ? "none" : "leaderboard"))}
            style={{
              backgroundColor: "#fff",
              color: "#222",
              border: "1px solid #bbb",
              borderRadius: "3px",
              padding: "3px 8px",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            🏆 Top {pool.topN} ({leaderboard.length})
          </button>
          <Link
            to="/pools"
            style={{ fontSize: "10px", color: "#555", textDecoration: "underline", marginLeft: "2px" }}
          >
            all pools
          </Link>
        </div>
      </div>

      {/* Donate USDC Drawer */}
      {activeTab === "donate" && (
        <div
          style={{
            marginTop: "8px",
            padding: "10px 12px",
            backgroundColor: "#ffffff",
            border: "1px solid #c5d1d1",
            borderRadius: "4px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              marginBottom: "8px",
            }}
          >
            <div>
              <strong>Fund the {boardTitle} Prize Pool in USDC</strong>
              <div style={{ fontSize: "10px", color: "#666", marginTop: "2px" }}>
                <strong>97%</strong> goes directly to this board&apos;s Prize Pool reserve (1%/day to Top {pool.topN} commenters) ·{" "}
                <strong>3%</strong> TopNews protocol fee. Activates at $1.00 USDC.
              </div>
            </div>
            <div style={{ display: "inline-flex", gap: "4px" }}>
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
                    fontSize: "11px",
                    padding: "4px 9px",
                    cursor: "pointer",
                    fontWeight: donateChain === chain ? 700 : 400,
                    backgroundColor: donateChain === chain ? "#053eff" : "#f5f5f5",
                    color: donateChain === chain ? "#fff" : "#222",
                    border: "1px solid #ccc",
                    borderRadius: "3px",
                  }}
                >
                  {chain === "solana" ? "USDC (Solana)" : "USDC (Ethereum)"}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
            {["5", "25", "100", "500"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDonateAmount(preset)}
                style={{
                  fontSize: "11px",
                  padding: "3px 8px",
                  cursor: "pointer",
                  backgroundColor: donateAmount === preset ? "#e6f5ee" : "#f5f5f5",
                  border: donateAmount === preset ? "1px solid #0d7a4f" : "1px solid #ccc",
                  borderRadius: "3px",
                  fontWeight: donateAmount === preset ? 700 : 400,
                }}
              >
                ${preset}
              </button>
            ))}
            <input
              type="text"
              inputMode="decimal"
              value={donateAmount}
              onChange={(e) => setDonateAmount(e.target.value)}
              placeholder="Amount USDC"
              style={{ width: "86px", padding: "3px 6px", fontSize: "11px" }}
            />
            <button
              type="button"
              disabled={donateBusy}
              onClick={() => void handleWalletDonate()}
              style={{
                backgroundColor: "#0d7a4f",
                color: "#fff",
                border: "none",
                borderRadius: "3px",
                padding: "4px 11px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: donateBusy ? "wait" : "pointer",
              }}
            >
              {donateBusy
                ? "Processing..."
                : `Donate $${donateAmount || "0"} ${donateChain === "solana" ? "USDC-SOL" : "USDC-ETH"}`}
            </button>
          </div>

          {reserveAddr && (
            <div
              style={{
                backgroundColor: "#f7f9f9",
                border: "1px solid #e0e6e6",
                borderRadius: "3px",
                padding: "7px 8px",
                fontSize: "10px",
              }}
            >
              <div style={{ marginBottom: "5px", wordBreak: "break-all" }}>
                <strong>{donateChain === "solana" ? "Solana" : "Ethereum"} Prize Pool Reserve:</strong>{" "}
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
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                <input
                  type="text"
                  value={manualTxHash}
                  onChange={(e) => setManualTxHash(e.target.value)}
                  placeholder={
                    donateChain === "solana"
                      ? "Already sent USDC-SOL? Paste tx signature to verify..."
                      : "Already sent USDC-ETH? Paste 0x tx hash to verify..."
                  }
                  style={{ flex: "1 1 220px", fontSize: "11px", padding: "3px 6px" }}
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
                  style={{ fontSize: "11px", padding: "3px 9px", cursor: "pointer" }}
                >
                  Verify Tx
                </button>
              </div>
            </div>
          )}

          {donateMsg && <div style={{ marginTop: "6px", color: "#0d7a4f", fontWeight: 600 }}>{donateMsg}</div>}
          {donateErr && <div style={{ marginTop: "6px", color: "#c00", fontWeight: 600 }}>{donateErr}</div>}

          {recentDonations.length > 0 && (
            <div style={{ marginTop: "8px", borderTop: "1px solid #eee", paddingTop: "6px", fontSize: "10px", color: "#666" }}>
              <strong>Recent Verified Deposits:</strong>{" "}
              {recentDonations.slice(0, 5).map((d, i) => (
                <span key={d.id}>
                  {i > 0 ? " · " : ""}+{fmtMicroUsdc(d.poolMicroUsdc)} ({d.chain === "solana" ? "SOL" : "ETH"})
                  {d.donorUsername ? ` by ${d.donorUsername}` : ""}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Top 30 Commenters Leaderboard Drawer */}
      {activeTab === "leaderboard" && (
        <div
          style={{
            marginTop: "8px",
            padding: "10px 12px",
            backgroundColor: "#ffffff",
            border: "1px solid #c5d1d1",
            borderRadius: "4px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: "6px",
              marginBottom: "6px",
            }}
          >
            <strong>
              Today&apos;s Top {pool.topN} Commenters ({fmtMicroUsdc(perSlotMicro)}/day per slot · paid 3:00 AM EST / Midnight PST)
            </strong>
            <span style={{ fontSize: "10px", color: "#666" }}>
              {totalMicro < BigInt(pool.minActivationMicroUsdc || "1000000")
                ? `Needs $1.00 USDC to activate (${fmtMicroUsdc(totalMicro)} / $1.00)`
                : `${leaderboard.length}/${pool.topN} slots filled — unused slots stay in pool`}
            </span>
          </div>

          {leaderboard.length === 0 ? (
            <div style={{ color: "#777", padding: "6px 0" }}>
              No commenters ranked today on {boardTitle} yet — post a comment on any story below to claim #1!
            </div>
          ) : (
            <div style={{ maxHeight: "240px", overflowY: "auto" }}>
              <table cellPadding={4} cellSpacing={0} style={{ width: "100%", fontSize: "11px", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #ccc", textAlign: "left", color: "#666", fontSize: "10px" }}>
                    <th>#</th>
                    <th>Commenter</th>
                    <th style={{ textAlign: "right" }}>Score</th>
                    <th style={{ textAlign: "right" }}>Est. Daily</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row) => (
                    <tr key={row.userId} style={{ borderBottom: "1px solid #f0f0f0" }}>
                      <td style={{ fontWeight: 700, color: "#555" }}>{row.rank}</td>
                      <td>
                        <Link
                          to={`/user/${encodeURIComponent(row.username)}`}
                          style={{ color: "#000", fontWeight: 600 }}
                        >
                          {row.username}
                        </Link>
                        <Og69Badge verified={row.og69Verified} />{" "}
                        <span style={{ fontSize: "10px", color: "#828282" }}>
                          ({row.commentCount} {row.commentCount === 1 ? "comment" : "comments"})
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

          <div style={{ marginTop: "8px", borderTop: "1px solid #eee", paddingTop: "6px", fontSize: "10px", color: "#666" }}>
            {me && BigInt(me.globalAccruedMicroUsdc) > 0n ? (
              <span>
                You have <strong style={{ color: "#0d7a4f" }}>{fmtMicroUsdc(me.globalAccruedMicroUsdc)} USDC</strong> accrued across TopNews —{" "}
              </span>
            ) : null}
            Collect daily prize pool payouts into your withdrawable{" "}
            <Link to="/profile" style={{ color: "#053eff", textDecoration: "underline", fontWeight: 600 }}>
              Profile → Comment Earnings Wallet
            </Link>
            .
          </div>
        </div>
      )}
    </div>
  );
};

export default BoardPrizePoolBar;
