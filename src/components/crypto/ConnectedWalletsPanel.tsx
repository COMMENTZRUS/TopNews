import React, { useMemo, useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";

interface ConnectedWalletItem {
  address: string;
  chainType: "ethereum" | "solana";
  walletClientType: string;
  isEmbedded: boolean;
  isLinkedAccount: boolean;
}

function formatWalletClientLabel(raw?: string, isEmbedded?: boolean): string {
  if (isEmbedded) return "Privy Embedded";
  const key = (raw || "").trim().toLowerCase();
  const labels: Record<string, string> = {
    metamask: "MetaMask",
    phantom: "Phantom",
    coinbase_wallet: "Coinbase Wallet",
    rainbow: "Rainbow",
    solflare: "Solflare",
    backpack: "Backpack",
    rabby_wallet: "Rabby",
    wallet_connect: "WalletConnect",
    zerion: "Zerion",
    okx_wallet: "OKX Wallet",
    privy: "Privy Embedded",
    "privy-v2": "Privy Embedded",
    ethereum: "Ethereum Wallet",
    solana: "Solana Wallet",
  };
  if (labels[key]) return labels[key];
  if (!key) return "External Wallet";
  return key
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

function shortAddress(address: string): string {
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function explorerUrl(chainType: "ethereum" | "solana", address: string): string {
  return chainType === "ethereum"
    ? `https://etherscan.io/address/${encodeURIComponent(address)}`
    : `https://solscan.io/account/${encodeURIComponent(address)}`;
}

type Props = {
  og69Verified?: boolean;
  onOg69Updated?: () => void;
};

export const ConnectedWalletsPanel: React.FC<Props> = ({
  og69Verified,
  onOg69Updated,
}) => {
  const { ready, authenticated, user, linkWallet, unlinkWallet, getAccessToken } = usePrivy();
  const { wallets } = useWallets();

  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [unlinkingAddress, setUnlinkingAddress] = useState<string | null>(null);
  const [verifyingOg69, setVerifyingOg69] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const connectedWallets = useMemo<ConnectedWalletItem[]>(() => {
    const byKey = new Map<string, ConnectedWalletItem>();
    const makeKey = (addr: string, chain: "ethereum" | "solana") =>
      chain === "ethereum" ? `eth:${addr.toLowerCase()}` : `sol:${addr}`;

    // 1. Persisted Privy linked accounts (multi-wallet source of truth, OpenSea-style)
    if (Array.isArray(user?.linkedAccounts)) {
      for (const acc of user.linkedAccounts) {
        if (acc?.type !== "wallet" || !acc.address) continue;
        const chain: "ethereum" | "solana" =
          acc.chainType === "solana" || !acc.address.startsWith("0x")
            ? "solana"
            : "ethereum";
        const client = acc.walletClientType || chain;
        const isEmbedded =
          client === "privy" ||
          client === "privy-v2" ||
          acc.connectorType === "embedded";
        const key = makeKey(acc.address, chain);
        if (!byKey.has(key)) {
          byKey.set(key, {
            address: acc.address,
            chainType: chain,
            walletClientType: client,
            isEmbedded,
            isLinkedAccount: true,
          });
        }
      }
    }

    // 2. Active session wallets (external browser extensions or newly created embedded wallets)
    for (const w of wallets) {
      const addr = (w.address || w.walletAddress || "").trim();
      if (!addr) continue;
      const chain: "ethereum" | "solana" =
        w.chainType === "solana" || !addr.startsWith("0x") ? "solana" : "ethereum";
      const key = makeKey(addr, chain);
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.isEmbedded && w.walletClientType && existing.walletClientType === chain) {
          existing.walletClientType = w.walletClientType;
        }
        continue;
      }
      const client = w.walletClientType || chain;
      const isEmbedded = Boolean(
        w.isEmbedded ||
          client === "privy" ||
          client === "privy-v2" ||
          w.connectorType === "embedded",
      );
      byKey.set(key, {
        address: addr,
        chainType: chain,
        walletClientType: client,
        isEmbedded,
        isLinkedAccount: false,
      });
    }

    // Show external user-connected wallets first, then Privy embedded wallets
    return Array.from(byKey.values()).sort((a, b) => {
      if (a.isEmbedded !== b.isEmbedded) return a.isEmbedded ? 1 : -1;
      if (a.chainType !== b.chainType) return a.chainType === "ethereum" ? -1 : 1;
      return a.address.localeCompare(b.address);
    });
  }, [user, wallets]);

  const ethCount = connectedWallets.filter((w) => w.chainType === "ethereum").length;
  const solCount = connectedWallets.filter((w) => w.chainType === "solana").length;
  const totalLinkedAccounts = user?.linkedAccounts?.length ?? 0;

  const handleCopy = (addr: string) => {
    void navigator.clipboard?.writeText(addr);
    setCopiedAddress(addr);
    window.setTimeout(() => {
      setCopiedAddress((cur) => (cur === addr ? null : cur));
    }, 1800);
  };

  const handleUnlink = async (wallet: ConnectedWalletItem) => {
    if (wallet.isEmbedded || unlinkingAddress) return;
    if (totalLinkedAccounts <= 1) {
      setErrorMsg("You cannot disconnect your only login method.");
      return;
    }
    if (!window.confirm(`Disconnect wallet ${shortAddress(wallet.address)} from your account?`)) {
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setUnlinkingAddress(wallet.address);
    try {
      await unlinkWallet(wallet.address);
      setStatusMsg(`Disconnected ${shortAddress(wallet.address)}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not disconnect wallet. Please try again.",
      );
    } finally {
      setUnlinkingAddress(null);
    }
  };

  const handleVerifyOg69 = async () => {
    if (verifyingOg69) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setVerifyingOg69(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMsg("Sign in to verify OG69 ownership.");
        return;
      }
      const addresses = connectedWallets.map((w) => w.address);
      const res = await fetch(`${getApiBase()}/users/me/rich-mans-access`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ addresses }),
      });
      const json = (await res.json().catch(() => null)) as {
        hasAccess?: boolean;
        matchedWallet?: string;
        checkedWallets?: number;
        reason?: string;
      } | null;
      if (res.ok && json?.hasAccess) {
        setStatusMsg(
          `OG69 verified${json.matchedWallet ? ` on ${shortAddress(json.matchedWallet)}` : ""}!`,
        );
        onOg69Updated?.();
      } else {
        setStatusMsg(
          json?.reason ||
            `Checked ${json?.checkedWallets ?? ethCount} Ethereum wallet(s) — no OG69 NFT found.`,
        );
      }
    } catch {
      setErrorMsg("Could not check OG69 ownership right now.");
    } finally {
      setVerifyingOg69(false);
    }
  };

  if (!authenticated) return null;

  return (
    <div
      id="connected-wallets"
      style={{
        margin: "14px 0",
        padding: "14px",
        backgroundColor: "#ffffff",
        border: "1px solid #d5dede",
        borderRadius: "6px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
        boxSizing: "border-box",
      }}
    >
      {/* Header + Multi-Wallet Connect Actions */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          marginBottom: "10px",
        }}
      >
        <div>
          <strong style={{ fontSize: "13px", color: "#111" }}>
            Connected Wallets ({connectedWallets.length})
          </strong>
          <div style={{ fontSize: "10px", color: "#666", marginTop: "2px" }}>
            Link multiple Ethereum &amp; Solana wallets (MetaMask, Phantom, Coinbase, Rainbow, Solflare, etc.) — {ethCount} ETH · {solCount} SOL
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
              linkWallet("ethereum-and-solana");
            }}
            style={{
              backgroundColor: "#053eff",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              padding: "6px 12px",
              fontSize: "11px",
              fontWeight: 700,
              cursor: ready ? "pointer" : "wait",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            + Connect Wallet
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
              linkWallet("ethereum-only");
            }}
            style={{
              backgroundColor: "#f3f5ff",
              color: "#223",
              border: "1px solid #c9d4ff",
              borderRadius: "4px",
              padding: "5px 9px",
              fontSize: "11px",
              fontWeight: 600,
              cursor: ready ? "pointer" : "wait",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            + ETH
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
              linkWallet("solana-only");
            }}
            style={{
              backgroundColor: "#f7f3ff",
              color: "#321",
              border: "1px solid #dccbff",
              borderRadius: "4px",
              padding: "5px 9px",
              fontSize: "11px",
              fontWeight: 600,
              cursor: ready ? "pointer" : "wait",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            + SOL
          </button>
          {ethCount > 0 && (
            <button
              type="button"
              disabled={verifyingOg69}
              onClick={() => void handleVerifyOg69()}
              style={{
                backgroundColor: og69Verified ? "#e8f7ef" : "#f5f5f5",
                color: og69Verified ? "#0d7a4f" : "#333",
                border: og69Verified ? "1px solid #a7dfc4" : "1px solid #ccc",
                borderRadius: "4px",
                padding: "5px 9px",
                fontSize: "10px",
                fontWeight: 600,
                cursor: verifyingOg69 ? "wait" : "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {verifyingOg69
                ? "Checking OG69..."
                : og69Verified
                  ? "OG69 Verified ✓"
                  : "Verify OG69 NFT"}
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          style={{
            marginBottom: "8px",
            padding: "6px 8px",
            backgroundColor: "#e8f7ef",
            border: "1px solid #b8e6cd",
            borderRadius: "4px",
            color: "#0d7a4f",
            fontSize: "11px",
          }}
        >
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          style={{
            marginBottom: "8px",
            padding: "6px 8px",
            backgroundColor: "#fdeeee",
            border: "1px solid #f2bcbc",
            borderRadius: "4px",
            color: "#b00020",
            fontSize: "11px",
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Wallet List */}
      {connectedWallets.length === 0 ? (
        <div
          style={{
            padding: "12px",
            backgroundColor: "#f7f9f9",
            border: "1px dashed #ccd8d8",
            borderRadius: "4px",
            color: "#666",
            fontSize: "11px",
          }}
        >
          No wallets connected yet. Click <strong>+ Connect Wallet</strong> to link MetaMask,
          Phantom, Coinbase Wallet, or any other Ethereum / Solana wallet.
        </div>
      ) : (
        <div
          style={{
            border: "1px solid #e4ecec",
            borderRadius: "4px",
            overflow: "hidden",
          }}
        >
          {connectedWallets.map((w, idx) => {
            const isEth = w.chainType === "ethereum";
            const clientLabel = formatWalletClientLabel(w.walletClientType, w.isEmbedded);
            return (
              <div
                key={`${w.chainType}:${w.address}`}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  padding: "8px 10px",
                  backgroundColor: idx % 2 === 0 ? "#ffffff" : "#fafcfc",
                  borderTop: idx === 0 ? "none" : "1px solid #edf2f2",
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 }}>
                  <span
                    style={{
                      display: "inline-block",
                      minWidth: "34px",
                      textAlign: "center",
                      fontSize: "10px",
                      fontWeight: 700,
                      padding: "2px 6px",
                      borderRadius: "3px",
                      backgroundColor: isEth ? "#eef2ff" : "#f3ecff",
                      color: isEth ? "#3b5bdb" : "#7048e8",
                      border: isEth ? "1px solid #cbd5ff" : "1px solid #d8c4ff",
                    }}
                  >
                    {isEth ? "ETH" : "SOL"}
                  </span>

                  <span style={{ fontWeight: 700, color: "#222", fontSize: "11px" }}>
                    {clientLabel}
                  </span>

                  <code
                    title={w.address}
                    style={{
                      fontSize: "11px",
                      color: "#333",
                      backgroundColor: "#f2f5f5",
                      padding: "2px 6px",
                      borderRadius: "3px",
                      wordBreak: "break-all",
                    }}
                  >
                    {shortAddress(w.address)}
                  </code>

                  {w.isEmbedded ? (
                    <span
                      style={{
                        fontSize: "9px",
                        padding: "1px 5px",
                        borderRadius: "3px",
                        backgroundColor: "#f0f0f0",
                        color: "#666",
                      }}
                    >
                      Embedded
                    </span>
                  ) : (
                    <span
                      style={{
                        fontSize: "9px",
                        padding: "1px 5px",
                        borderRadius: "3px",
                        backgroundColor: "#e8f7ef",
                        color: "#0d7a4f",
                      }}
                    >
                      Linked
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => handleCopy(w.address)}
                    style={{
                      fontSize: "10px",
                      padding: "2px 7px",
                      cursor: "pointer",
                      backgroundColor: "#fff",
                      border: "1px solid #ccc",
                      borderRadius: "3px",
                    }}
                  >
                    {copiedAddress === w.address ? "Copied!" : "Copy"}
                  </button>
                  <a
                    href={explorerUrl(w.chainType, w.address)}
                    target="_blank"
                    rel="noreferrer noopener"
                    style={{
                      fontSize: "10px",
                      color: "#555",
                      textDecoration: "underline",
                      padding: "0 2px",
                    }}
                  >
                    {isEth ? "Etherscan" : "Solscan"}
                  </a>
                  {!w.isEmbedded && w.isLinkedAccount && (
                    <button
                      type="button"
                      disabled={unlinkingAddress === w.address}
                      onClick={() => void handleUnlink(w)}
                      style={{
                        fontSize: "10px",
                        padding: "2px 7px",
                        cursor: unlinkingAddress === w.address ? "wait" : "pointer",
                        backgroundColor: "#fff",
                        color: "#b00020",
                        border: "1px solid #e5bcbc",
                        borderRadius: "3px",
                      }}
                    >
                      {unlinkingAddress === w.address ? "Removing..." : "Disconnect"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ConnectedWalletsPanel;
