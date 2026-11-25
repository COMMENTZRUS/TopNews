import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession, useWallets } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { getApiBase } from "../lib/apiBase";
import Popup from "../pages/usernamePopup";

const DEFAULT_OPENSEA_URL =
  (import.meta.env.VITE_RICH_MANS_NFT_OPENSEA_URL as string | undefined)?.trim() ||
  "https://opensea.io";

type AccessStatus = "signed-out" | "checking" | "denied" | "granted";

interface RichMansAccessResponse {
  hasAccess?: boolean;
  configured?: boolean;
  chain?: string;
  openSeaUrl?: string;
  matchedWallet?: string;
  checkedWallets?: number;
  reason?: string;
}

function shortAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export const RichMansNftGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { ready, authenticated, user, login, logout, linkWallet, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { username, usernameMissing, emailMissing } = useViewerSession();
  const { isPopupOpen, setPopupOpen } = usePopup();

  const [status, setStatus] = useState<AccessStatus>("signed-out");
  const [openSeaUrl, setOpenSeaUrl] = useState<string>(DEFAULT_OPENSEA_URL);
  const [reason, setReason] = useState<string | null>(null);
  const [recheckNonce, setRecheckNonce] = useState(0);

  // Ensure mandatory username/email onboarding popup opens cleanly even while gated
  useEffect(() => {
    if (authenticated && ((usernameMissing && !username) || emailMissing)) {
      setPopupOpen(true);
    }
  }, [authenticated, usernameMissing, username, emailMissing, setPopupOpen]);

  // Fetch public OpenSea collection link config once so even signed-out users get live link
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${getApiBase()}/users/rich-mans-config`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const cfg = (await res.json()) as { openSeaUrl?: string } | null;
        if (!controller.signal.aborted && cfg?.openSeaUrl) {
          setOpenSeaUrl(cfg.openSeaUrl);
        }
      } catch {
        /* keep default OpenSea URL */
      }
    })();
    return () => controller.abort();
  }, []);

  const walletAddresses = useMemo(() => {
    const set = new Set<string>();
    for (const w of wallets) {
      const addr = (w.address || w.walletAddress || "").trim();
      if (addr) set.add(addr);
    }
    if (user?.wallet?.address?.trim()) {
      set.add(user.wallet.address.trim());
    }
    if (Array.isArray(user?.linkedAccounts)) {
      for (const acc of user.linkedAccounts) {
        if (acc?.type === "wallet" && acc.address?.trim()) {
          set.add(acc.address.trim());
        }
      }
    }
    return Array.from(set);
  }, [wallets, user]);

  const walletKey = walletAddresses.join(",");

  const verifyAccess = useCallback(
    async (signal?: AbortSignal) => {
      if (!authenticated) {
        setStatus("signed-out");
        setReason(null);
        return;
      }

      setStatus("checking");
      setReason(null);

      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) {
          if (!signal?.aborted) setStatus("denied");
          return;
        }
        const addresses = walletKey ? walletKey.split(",") : [];
        const res = await fetch(`${getApiBase()}/users/me/rich-mans-access`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ wallets: addresses }),
          signal,
        });
        if (signal?.aborted) return;
        if (!res.ok) {
          setStatus("denied");
          setReason("verification_failed");
          return;
        }
        const data = (await res.json()) as RichMansAccessResponse;
        if (data.openSeaUrl) setOpenSeaUrl(data.openSeaUrl);
        if (data.hasAccess) {
          setStatus("granted");
          setReason(null);
        } else {
          setStatus("denied");
          setReason(data.reason || "nft_not_found");
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setStatus("denied");
        setReason("verification_failed");
      }
    },
    [authenticated, getAccessToken, walletKey],
  );

  useEffect(() => {
    if (!authenticated) {
      setStatus("signed-out");
      setReason(null);
      return;
    }
    if (!ready) {
      setStatus("checking");
      return;
    }
    const controller = new AbortController();
    void verifyAccess(controller.signal);
    return () => controller.abort();
  }, [authenticated, ready, walletKey, recheckNonce, verifyAccess]);

  if (status === "granted") {
    return <>{children}</>;
  }

  const handleLabel = username || user?.email?.address || null;

  return (
    <div style={{ minHeight: "100vh", position: "relative" }}>
      {isPopupOpen && <Popup />}

      {/* Blurred non-interactive shell behind popup — zero page content rendered */}
      <div
        aria-hidden="true"
        style={{
          filter: "blur(4px)",
          pointerEvents: "none",
          userSelect: "none",
          minHeight: "100vh",
        }}
      >
        <center>
          <table
            id="hnmain"
            cellPadding="0"
            cellSpacing="0"
            width="85%"
            style={{ backgroundColor: "#f5f8f8", minHeight: "82vh" }}
          >
            <tbody>
              <tr>
                <td style={{ backgroundColor: "#ff6600", height: "24px", padding: "4px 8px" }}>
                  <span
                    className="pagetop"
                    style={{ color: "white", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "10pt" }}
                  >
                    <b style={{ color: "white" }}>A Rich Mans News</b> new | comments | ask | show | jobs | submit
                  </span>
                </td>
              </tr>
              <tr>
                <td style={{ padding: "24px" }} />
              </tr>
            </tbody>
          </table>
        </center>
      </div>

      {/* Full-screen blocking NFT Gate popup overlay (below usernamePopup z-1000 & Privy modal) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rich-mans-gate-title"
        style={{
          position: "fixed",
          inset: 0,
          backgroundColor: "rgba(0, 0, 0, 0.45)",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
          zIndex: 900,
        }}
      >
        <div
          style={{
            backgroundColor: "#ffffff",
            border: "2px solid #ff6600",
            borderRadius: "14px",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.22)",
            width: "100%",
            maxWidth: "420px",
            padding: "28px 24px 22px",
            boxSizing: "border-box",
            fontFamily: "Verdana, Geneva, sans-serif",
            textAlign: "center",
            color: "#222",
          }}
        >
          <div style={{ fontSize: "44px", lineHeight: 1, marginBottom: "10px" }}>🤑</div>
          <h2
            id="rich-mans-gate-title"
            style={{
              margin: "0 0 10px",
              fontSize: "18px",
              fontWeight: 700,
              color: "#111",
            }}
          >
            Welcome to A Rich Mans News
          </h2>

          {status === "signed-out" && (
            <>
              <p
                style={{
                  margin: "0 0 20px",
                  fontSize: "13px",
                  lineHeight: 1.55,
                  color: "#555",
                }}
              >
                This page is NFT-gated. Sign in and connect a wallet holding our collection NFT to
                unlock access.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <button
                  type="button"
                  onClick={login}
                  style={{
                    backgroundColor: "#ff6600",
                    color: "#fff",
                    border: "none",
                    borderRadius: "6px",
                    padding: "11px 16px",
                    fontSize: "13px",
                    fontWeight: 700,
                    fontFamily: "Verdana, Geneva, sans-serif",
                    cursor: "pointer",
                  }}
                >
                  Sign In to Verify NFT
                </button>
                <a
                  href={openSeaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-block",
                    backgroundColor: "#f5f8f8",
                    color: "#111",
                    border: "1px solid #d5d5d5",
                    borderRadius: "6px",
                    padding: "10px 16px",
                    fontSize: "13px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Get an NFT on OpenSea ↗
                </a>
              </div>
            </>
          )}

          {status === "checking" && (
            <p
              style={{
                margin: "12px 0 20px",
                fontSize: "13px",
                lineHeight: 1.55,
                color: "#555",
              }}
            >
              Checking your connected wallet for an A Rich Mans News NFT...
            </p>
          )}

          {status === "denied" && (
            <>
              <p
                style={{
                  margin: "0 0 12px",
                  fontSize: "13px",
                  lineHeight: 1.55,
                  color: "#555",
                }}
              >
                {reason === "no_matching_chain_wallet"
                  ? "Link the wallet holding your A Rich Mans News NFT to unlock this page, or pick one up on OpenSea."
                  : "No qualifying A Rich Mans News NFT was found in your wallet. Link a wallet holding the NFT or get one on OpenSea to enter."}
              </p>
              {handleLabel && (
                <div
                  style={{
                    fontSize: "11px",
                    color: "#777",
                    marginBottom: "16px",
                    backgroundColor: "#f7f7f7",
                    borderRadius: "6px",
                    padding: "8px 10px",
                  }}
                >
                  Signed in as <strong>{handleLabel}</strong>
                  {walletAddresses.length > 0 && (
                    <div style={{ marginTop: "3px" }}>
                      Wallet{walletAddresses.length > 1 ? "s" : ""}:{" "}
                      {walletAddresses.slice(0, 2).map(shortAddress).join(", ")}
                    </div>
                  )}
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <button
                  type="button"
                  onClick={linkWallet}
                  style={{
                    backgroundColor: "#ff6600",
                    color: "#fff",
                    border: "none",
                    borderRadius: "6px",
                    padding: "11px 16px",
                    fontSize: "13px",
                    fontWeight: 700,
                    fontFamily: "Verdana, Geneva, sans-serif",
                    cursor: "pointer",
                  }}
                >
                  Link Wallet
                </button>
                <a
                  href={openSeaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-block",
                    backgroundColor: "#f5f8f8",
                    color: "#111",
                    border: "1px solid #d5d5d5",
                    borderRadius: "6px",
                    padding: "10px 16px",
                    fontSize: "13px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Get an NFT on OpenSea ↗
                </a>
                <button
                  type="button"
                  onClick={() => setRecheckNonce((n) => n + 1)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#666",
                    fontSize: "12px",
                    fontFamily: "Verdana, Geneva, sans-serif",
                    textDecoration: "underline",
                    cursor: "pointer",
                    padding: "4px",
                  }}
                >
                  Re-check wallet
                </button>
              </div>
            </>
          )}

          <div
            style={{
              marginTop: "18px",
              paddingTop: "12px",
              borderTop: "1px solid #eee",
              fontSize: "12px",
              color: "#828282",
              display: "flex",
              justifyContent: "center",
              gap: "12px",
            }}
          >
            <Link to="/" style={{ color: "#828282", textDecoration: "underline" }}>
              ← Back to TopNews
            </Link>
            {authenticated && (
              <>
                <span>|</span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: "#828282",
                    fontSize: "12px",
                    fontFamily: "Verdana, Geneva, sans-serif",
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  logout
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default RichMansNftGate;
