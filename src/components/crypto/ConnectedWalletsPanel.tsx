import React, { useMemo, useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError } from "../../lib/apiClient";
import { shortAddress } from "../../lib/usdcFormat";
import { addressExplorerHref } from "../../lib/usdcTransfers";
import { collectLinkedWallets, type NormalizedWallet } from "../../lib/walletNormalize";

type ConnectedWalletItem = NormalizedWallet;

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

function formatOg69FailureReason(reason?: string | null, checkedWallets?: number): string {
  const checked = typeof checkedWallets === "number" ? checkedWallets : 0;
  const code = (reason || "").trim().toLowerCase();
  switch (code) {
    case "nft_not_found":
      return `Checked ${checked} Ethereum wallet${checked === 1 ? "" : "s"} — no Original Sixty Nine (OG69) NFT found.`;
    case "no_matching_chain_wallet":
      return "No linked Ethereum wallet found. Connect an Ethereum wallet holding an OG69 NFT to verify.";
    case "rpc_unavailable":
      return "Ethereum RPC verification is temporarily unavailable. Please try again in a moment.";
    case "verification_failed":
      return "Could not verify OG69 NFT ownership right now. Please try again.";
    case "not_configured":
      return "OG69 NFT verification is not currently configured.";
    case "":
      return `Checked ${checked} Ethereum wallet${checked === 1 ? "" : "s"} — no OG69 NFT found.`;
    default:
      if (/^[a-z0-9_]+$/.test(code)) {
        return `OG69 verification did not succeed (${code.replace(/_/g, " ")}). Checked ${checked} Ethereum wallet${checked === 1 ? "" : "s"}.`;
      }
      return reason!.trim();
  }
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

  const connectedWallets = useMemo<ConnectedWalletItem[]>(
    () => collectLinkedWallets(user, wallets),
    [user, wallets],
  );

  const accountWallets = useMemo(
    () => connectedWallets.filter((w) => w.isLinkedAccount || w.isEmbedded),
    [connectedWallets],
  );

  const ethCount = accountWallets.filter((w) => w.chainType === "ethereum").length;
  const solCount = accountWallets.filter((w) => w.chainType === "solana").length;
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
      const addresses = accountWallets
        .filter((w) => w.chainType === "ethereum")
        .map((w) => w.address);
      const res = await apiFetch("/users/me/rich-mans-access", {
        method: "POST",
        token,
        json: { wallets: addresses },
      });
      if (!res.ok) {
        setErrorMsg(await extractApiError(res, `OG69 verification failed (${res.status}).`));
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        hasAccess?: boolean;
        matchedWallet?: string;
        checkedWallets?: number;
        reason?: string;
      } | null;
      if (json?.hasAccess) {
        setStatusMsg(
          `OG69 verified${json.matchedWallet ? ` on ${shortAddress(json.matchedWallet)}` : ""}!`,
        );
        onOg69Updated?.();
      } else {
        setErrorMsg(formatOg69FailureReason(json?.reason, json?.checkedWallets ?? ethCount));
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
            Connected Wallets ({accountWallets.length})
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
                  ) : w.isLinkedAccount ? (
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
                  ) : (
                    <span
                      title="Detected in your browser extension, but not linked to this TopNews account yet."
                      style={{
                        fontSize: "9px",
                        padding: "1px 5px",
                        borderRadius: "3px",
                        backgroundColor: "#fff4e5",
                        color: "#8a5300",
                        border: "1px solid #f5d49c",
                      }}
                    >
                      Browser session (unlinked)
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
                    href={addressExplorerHref(w.chainType, w.address)}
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
                  {!w.isEmbedded && !w.isLinkedAccount && (
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={() => {
                        setErrorMsg(null);
                        setStatusMsg(null);
                        linkWallet(isEth ? "ethereum-only" : "solana-only");
                      }}
                      style={{
                        fontSize: "10px",
                        padding: "2px 7px",
                        cursor: ready ? "pointer" : "wait",
                        backgroundColor: "#eef2ff",
                        color: "#053eff",
                        border: "1px solid #c9d4ff",
                        borderRadius: "3px",
                        fontWeight: 600,
                      }}
                    >
                      Link
                    </button>
                  )}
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
