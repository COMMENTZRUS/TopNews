import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession, useWallets } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { apiFetch, isAbortError } from "../lib/apiClient";
import { shortAddress } from "../lib/usdcFormat";
import { collectLinkedWallets } from "../lib/walletNormalize";
import {
  clearRichMansGrantCache,
  deleteRichMansSessionGrant,
  hasFreshRichMansSessionGrant,
  setRichMansSessionGrant,
} from "../lib/richMansGrantCache";
import Popup from "../pages/usernamePopup";

export { clearRichMansGrantCache };

const DEFAULT_OPENSEA_URL =
  (import.meta.env.VITE_RICH_MANS_NFT_OPENSEA_URL as string | undefined)?.trim() ||
  "https://opensea.io/collection/original-sixty-nine";

function safeOpenSeaUrl(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return DEFAULT_OPENSEA_URL;
  try {
    const parsed = new URL(raw.trim());
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "opensea.io" || parsed.hostname === "www.opensea.io")
    ) {
      return parsed.toString();
    }
  } catch {
    /* ignore invalid URL */
  }
  return DEFAULT_OPENSEA_URL;
}

function OpenSeaLogoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="14 14 62 62"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block" }}
    >
      <path
        d="M22.2 46.5L22.4 46.2L35.9 25.1C36.1 24.8 36.6 24.8 36.8 25.2C39.1 30.3 41 37.9 40.3 42.3C40.1 43.9 39 46.2 38 47.8C37.9 48.1 37.7 48.4 37.5 48.7C37.4 48.8 37.3 48.9 37.1 48.9H22.6C22.2 48.9 22 48.5 22.2 46.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M74.4 51.9V53.8C74.4 54.1 74.2 54.4 73.9 54.5C72.2 55.2 66.5 57.9 64.1 61.1C61 65.4 58.6 71.7 53.3 71.7H30.3C22.9 71.7 16.9 65.7 16.9 58.3V58C16.9 57.6 17.2 57.3 17.6 57.3H33.5C34 57.3 34.3 57.7 34.3 58.2C34.2 59.3 34.5 60.5 35.1 61.5C36.3 63.6 38.5 64.9 41 64.9H50.2V60.2H41.1C40.6 60.2 40.3 59.6 40.6 59.2C40.7 59 40.9 58.7 41.1 58.4C41.8 57.4 42.9 55.8 44 53.9C44.7 52.6 45.4 51.2 46 49.7C46.1 49.5 46.2 49.2 46.3 48.9C46.5 48.4 46.7 47.9 46.8 47.4C47 46.7 47.1 46 47.2 45.3C47.5 43.3 47.4 41.1 47.1 38.8C47 37.9 46.8 37 46.6 36.1C46.4 35.2 46.2 34.3 46 33.4C45.9 33 45.8 32.5 45.6 32.1C45.3 31.1 45 30.1 44.7 29.2C44.6 28.9 44.5 28.6 44.4 28.3C44 27.2 43.5 26.2 43.1 25.4L42.8 24.7C42.6 24.3 42.4 24 42.3 23.7C42.1 23.3 42.5 22.9 42.9 23L48.7 24.6H48.8L49.5 24.8L50.2 25V20.5C50.2 19.3 51.2 18.3 52.4 18.3C53 18.3 53.6 18.5 54 18.9C54.4 19.3 54.6 19.9 54.6 20.5V26.2L55.9 26.6C56 26.6 56.1 26.7 56.2 26.8C56.6 27.1 57 27.5 57.5 28C57.9 28.4 58.4 28.9 58.9 29.4C60.1 30.8 61.5 32.6 62.6 34.7C63 35.3 63.3 36 63.6 36.7C64.4 38.5 64.9 40.5 64.9 42.5C64.9 43.3 64.8 44.1 64.6 44.9C64.5 45.5 64.3 46.1 64 46.8C63.6 47.9 62.9 49 62.1 50.1C61.8 50.5 61.5 50.9 61.1 51.3C60.6 51.9 60 52.4 59.4 52.9C59 53.2 58.6 53.6 58.2 53.9C57.6 54.3 57 54.7 56.4 55C56.2 55.1 56 55.3 55.8 55.4C55.4 55.6 55 55.8 54.6 55.9V60.2H56.6L67.6 57.1C67.7 57.1 67.8 57 67.9 57L73.5 51.4C73.9 51 74.4 51.3 74.4 51.9Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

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

interface RichMansFaqItem {
  question: string;
  answer: React.ReactNode;
}

const RICH_MANS_FAQ: RichMansFaqItem[] = [
  {
    question: "What are the advantages of holding the Rich Man’s News jpeg?",
    answer:
      "As one of the first 69 members of A Rich Man’s News feed, your comments will always be weighted higher than anyone else's across the Top News ecosystem, which means you are first in line for all reward pools. While poors clamour to make the top 30 lists, you’ll get there comfortably every time with top tier karma.",
  },
  {
    question:
      "Is the “Original 69” jpeg better for me than a similarly priced golf course membership?",
    answer: "Yes.",
  },
  {
    question: "What happens to my $100k?",
    answer: (
      <>
        <ul style={{ margin: "0 0 8px", paddingLeft: "18px", lineHeight: 1.55 }}>
          <li>$30k goes to ecosystem prize pools</li>
          <li>$30k goes to the Top News team</li>
          <li>$30k goes to the protocol vault</li>
          <li>$10k goes to your personal tip jar</li>
        </ul>
        <div>
          $40,000 total goes to reward other commenters as a “trickle down effect”. You know, that
          good ole special effect that keeps capitalism valid so the poors don’t revolt against us.
        </div>
      </>
    ),
  },
  {
    question: "Will I be able to recoup this investment?",
    answer:
      "Yes, there are multiple ways to monetize these fine jpegs, and the team here at Top News has a plan to make this purchase worthwhile for holders in the very near future.",
  },
  {
    question:
      "Is there any better way to flex how rich I am than spending one hundred thousand dollars on this original jpeg?",
    answer:
      "Only one, to gift some of these primo jpegs to your colleagues this holiday season.",
  },
  {
    question: "Is this still going to matter to me a year from now?",
    answer:
      "If you enjoy super high quality news commentary and getting paid for the rarity of your comments, then yes.",
  },
];

function hasRetainedGrantedWallets(prevKey: string | null, nextKey: string): boolean {
  if (prevKey === null) return false;
  if (!prevKey) return true;
  const nextSet = new Set(
    nextKey
      .split(",")
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean),
  );
  return prevKey
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .every((a) => nextSet.has(a));
}

export const RichMansNftGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const { ready, authenticated, user, login, linkWallet, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { username, usernameMissing, emailMissing } = useViewerSession();
  const { isPopupOpen, setPopupOpen } = usePopup();

  // M-15: Only include linked/embedded Ethereum wallets in OG69 verification & denied UI so
  // auto-connected unlinked extensions or Solana wallets never trigger redundant RPC checks.
  const walletAddresses = useMemo(
    () =>
      collectLinkedWallets(user, wallets)
        .filter((w) => (w.isLinkedAccount || w.isEmbedded) && w.chainType === "ethereum")
        .map((w) => w.address),
    [wallets, user],
  );

  const walletKey = walletAddresses.join(",");

  const [status, setStatus] = useState<AccessStatus>(() => {
    if (authenticated && hasFreshRichMansSessionGrant(user?.id, walletKey)) {
      return "granted";
    }
    if (!ready) return "checking";
    return authenticated ? "checking" : "signed-out";
  });
  // H-12: Track the exact user ID & granted wallet set that earned `status === "granted"` so
  // switching accounts or unlinking a wallet immediately revokes access and fails closed on errors.
  const grantedUserIdRef = useRef<string | null>(
    status === "granted" ? (user?.id ?? null) : null,
  );
  const grantedWalletKeyRef = useRef<string | null>(status === "granted" ? walletKey : null);
  const [openSeaUrl, setOpenSeaUrl] = useState<string>(() => safeOpenSeaUrl(DEFAULT_OPENSEA_URL));
  const [reason, setReason] = useState<string | null>(null);
  const [choseRich, setChoseRich] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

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
        const res = await apiFetch("/users/rich-mans-config", {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const cfg = (await res.json()) as { openSeaUrl?: string } | null;
        if (!controller.signal.aborted && cfg?.openSeaUrl) {
          setOpenSeaUrl(safeOpenSeaUrl(cfg.openSeaUrl));
        }
      } catch {
        /* keep default OpenSea URL */
      }
    })();
    return () => controller.abort();
  }, []);

  const verifyAccess = useCallback(
    async (signal?: AbortSignal) => {
      if (!authenticated) {
        grantedUserIdRef.current = null;
        grantedWalletKeyRef.current = null;
        setStatus("signed-out");
        setReason(null);
        return;
      }

      const canPreserveGrant = Boolean(
        user?.id &&
          grantedUserIdRef.current === user.id &&
          hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey),
      );
      if (!canPreserveGrant) {
        grantedUserIdRef.current = null;
        grantedWalletKeyRef.current = null;
      }

      // Never unmount already-granted children for the SAME user & retained wallets while
      // re-verifying in the background (e.g. linking an additional wallet while writing a draft).
      // Immediately reset to "checking" on user switch or wallet unlink (H-12).
      setStatus((prev) => (prev === "granted" && canPreserveGrant ? "granted" : "checking"));
      setReason(null);

      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) {
          if (!signal?.aborted) {
            if (user?.id) {
              deleteRichMansSessionGrant(user.id, walletKey);
            }
            grantedUserIdRef.current = null;
            grantedWalletKeyRef.current = null;
            setStatus("denied");
            setReason("verification_failed");
          }
          return;
        }
        const addresses = walletKey ? walletKey.split(",") : [];
        const res = await apiFetch("/users/me/rich-mans-access", {
          method: "POST",
          token,
          json: { wallets: addresses },
          signal,
        });
        if (signal?.aborted) return;
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            if (user?.id) {
              deleteRichMansSessionGrant(user.id, walletKey);
            }
            grantedUserIdRef.current = null;
            grantedWalletKeyRef.current = null;
            setStatus("denied");
            setReason("verification_failed");
            return;
          }
          const stillSameGrant = Boolean(
            user?.id &&
              grantedUserIdRef.current === user.id &&
              hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey),
          );
          if (!stillSameGrant) {
            grantedUserIdRef.current = null;
            grantedWalletKeyRef.current = null;
          }
          setStatus((prev) => (prev === "granted" && stillSameGrant ? "granted" : "denied"));
          setReason("verification_failed");
          return;
        }
        const data = (await res.json()) as RichMansAccessResponse;
        if (data.openSeaUrl) setOpenSeaUrl(safeOpenSeaUrl(data.openSeaUrl));
        if (data.hasAccess) {
          if (user?.id) {
            setRichMansSessionGrant(user.id, walletKey);
          }
          grantedUserIdRef.current = user?.id ?? null;
          grantedWalletKeyRef.current = walletKey;
          setStatus("granted");
          setReason(null);
        } else {
          if (user?.id) {
            deleteRichMansSessionGrant(user.id, walletKey);
          }
          grantedUserIdRef.current = null;
          grantedWalletKeyRef.current = null;
          setStatus("denied");
          setReason(data.reason || "nft_not_found");
        }
      } catch (err) {
        if (isAbortError(err)) return;
        const stillSameGrant = Boolean(
          user?.id &&
            grantedUserIdRef.current === user.id &&
            hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey),
        );
        if (!stillSameGrant) {
          grantedUserIdRef.current = null;
          grantedWalletKeyRef.current = null;
        }
        setStatus((prev) => (prev === "granted" && stillSameGrant ? "granted" : "denied"));
        setReason("verification_failed");
      }
    },
    [authenticated, getAccessToken, user?.id, walletKey],
  );

  useEffect(() => {
    // Check `!ready` BEFORE `!authenticated` so hydrating sessions show "Checking..."
    // instead of flashing "Sign In to Verify NFT".
    if (!ready) {
      const sameUser = Boolean(
        user?.id &&
          grantedUserIdRef.current === user.id &&
          hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey),
      );
      if (!sameUser) {
        grantedUserIdRef.current = null;
        grantedWalletKeyRef.current = null;
      }
      setStatus((prev) => (prev === "granted" && sameUser ? "granted" : "checking"));
      return;
    }
    if (!authenticated) {
      grantedUserIdRef.current = null;
      grantedWalletKeyRef.current = null;
      clearRichMansGrantCache();
      setStatus("signed-out");
      setReason(null);
      return;
    }
    if (hasFreshRichMansSessionGrant(user?.id, walletKey)) {
      grantedUserIdRef.current = user?.id ?? null;
      grantedWalletKeyRef.current = walletKey;
      setStatus("granted");
      setReason(null);
      return;
    }
    if (
      user?.id !== grantedUserIdRef.current ||
      !hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey)
    ) {
      grantedUserIdRef.current = null;
      grantedWalletKeyRef.current = null;
      setStatus("checking");
    }
    const controller = new AbortController();
    void verifyAccess(controller.signal);
    return () => controller.abort();
  }, [authenticated, ready, user?.id, walletKey, verifyAccess]);

  // Allow Escape key to exit the blocking modal cleanly back to TopNews.
  useEffect(() => {
    if (status === "granted" || isPopupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        navigate("/");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [status, isPopupOpen, navigate]);

  const grantMatchesCurrentUser = Boolean(
    authenticated &&
      user?.id &&
      grantedUserIdRef.current === user.id &&
      hasRetainedGrantedWallets(grantedWalletKeyRef.current, walletKey),
  );

  if (status === "granted" && grantMatchesCurrentUser) {
    return <div data-clarity-mask="true">{children}</div>;
  }

  const handleLabel = username || user?.email?.address || null;

  return (
    <div data-clarity-mask="true" style={{ minHeight: "100vh", position: "relative" }}>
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
                    <b style={{ color: "white" }}>A Rich Man&apos;s News</b> new | comments | ask | show | jobs | submit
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
          className="rich-mans-gate-modal"
          style={{
            backgroundColor: "#ffffff",
            border: "2px solid #ff6600",
            borderRadius: "14px",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.22)",
            width: "100%",
            maxWidth: "500px",
            maxHeight: "90vh",
            overflowY: "auto",
            padding: "24px 22px 20px",
            boxSizing: "border-box",
            fontFamily: "Verdana, Geneva, sans-serif",
            textAlign: "center",
            color: "#222",
          }}
        >
          {choseRich && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-start",
                gap: "8px",
                marginBottom: "10px",
                fontSize: "11px",
              }}
            >
              <button
                type="button"
                aria-label="Back to previous step"
                onClick={() => setChoseRich(false)}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "#555",
                  fontSize: "11px",
                  fontWeight: 600,
                  fontFamily: "Verdana, Geneva, sans-serif",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                ← Back
              </button>
            </div>
          )}
          <div style={{ fontSize: "40px", lineHeight: 1, marginBottom: "8px" }}>🤑</div>
          <h2
            id="rich-mans-gate-title"
            style={{
              margin: "0 0 10px",
              fontSize: "18px",
              fontWeight: 700,
              letterSpacing: choseRich ? "normal" : "0.04em",
              color: "#111",
            }}
          >
            {choseRich ? "Welcome to A Rich Man's News" : "A RICH MAN'S NEWS"}
          </h2>

          <p
            style={{
              margin: choseRich ? "0 auto 18px" : "0 0 16px",
              maxWidth: choseRich ? "400px" : undefined,
              fontSize: "12.5px",
              lineHeight: 1.55,
              color: "#444",
            }}
          >
            {choseRich ? (
              <>
                This ultra luxury news feed is token-gated to holders of the{" "}
                <strong>Original Sixty Nine</strong> NFT collection on Ethereum.
                <br />
                Sign in and link your wallet to gain access.
              </>
            ) : (
              <>
                Welcome to the world&apos;s most luxurious news feed. You&apos;ve always wanted a
                Hacker News instance with a 6 figure buy in, and now it&apos;s here. Are you ready
                to upgrade to a richer and more exclusive news experience than MSM would ever allow?
              </>
            )}
          </p>

          {status === "checking" && !choseRich && (
            <div style={{ padding: "8px 0 6px" }}>
              <p
                style={{
                  margin: "0 0 14px",
                  fontSize: "12.5px",
                  lineHeight: 1.55,
                  color: "#555",
                }}
              >
                Checking your connected wallet for an Original Sixty Nine NFT...
              </p>
              <Link
                to="/"
                style={{
                  fontSize: "11.5px",
                  color: "#053eff",
                  fontWeight: 700,
                  textDecoration: "underline",
                }}
              >
                ← Back to TopNews
              </Link>
            </div>
          )}

          {status !== "checking" && !choseRich && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "10px",
              }}
            >
              <button
                type="button"
                onClick={() => setChoseRich(true)}
                style={{
                  backgroundColor: "#d92626",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "6px",
                  padding: "11px 12px",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  fontFamily: "Verdana, Geneva, sans-serif",
                  cursor: "pointer",
                }}
              >
                Yes, I&apos;m rich
              </button>
              <Link
                to="/"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "#053eff",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "6px",
                  padding: "11px 12px",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  fontFamily: "Verdana, Geneva, sans-serif",
                  textDecoration: "none",
                }}
              >
                No, I&apos;m poor
              </Link>
            </div>
          )}

          {choseRich && (
            <>
              {/* Collapsible FAQ Accordion */}
              <div
                style={{
                  marginTop: "6px",
                  paddingTop: "12px",
                  borderTop: "1px solid #ececec",
                  textAlign: "left",
                }}
              >
                <div
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "#ff6600",
                    marginBottom: "8px",
                  }}
                >
                  Frequently Asked Questions
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {RICH_MANS_FAQ.map((item, idx) => {
                    const isOpen = openFaqIndex === idx;
                    return (
                      <div
                        key={item.question}
                        style={{
                          border: `1px solid ${isOpen ? "#ffb380" : "#e3e6e6"}`,
                          borderRadius: "7px",
                          backgroundColor: isOpen ? "#fffaf5" : "#fafafa",
                          overflow: "hidden",
                        }}
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqIndex((cur) => (cur === idx ? null : idx))}
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "flex-start",
                            justifyContent: "space-between",
                            gap: "8px",
                            padding: "9px 11px",
                            background: "none",
                            border: "none",
                            textAlign: "left",
                            fontFamily: "Verdana, Geneva, sans-serif",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            lineHeight: 1.4,
                            color: "#111",
                            cursor: "pointer",
                          }}
                        >
                          <span>{item.question}</span>
                          <span
                            aria-hidden="true"
                            style={{
                              color: "#ff6600",
                              fontSize: "12px",
                              lineHeight: 1.2,
                              flexShrink: 0,
                            }}
                          >
                            {isOpen ? "▾" : "▸"}
                          </span>
                        </button>
                        {isOpen && (
                          <div
                            style={{
                              padding: "0 11px 10px",
                              fontSize: "11.5px",
                              lineHeight: 1.55,
                              color: "#444",
                            }}
                          >
                            {item.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Wallet Verification & OpenSea Actions (below FAQ) */}
              <div
                style={{
                  marginTop: "16px",
                  paddingTop: "14px",
                  borderTop: "1px solid #ececec",
                }}
              >
                {status === "signed-out" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={login}
                      style={{
                        backgroundColor: "#15803d",
                        color: "#fff",
                        border: "none",
                        borderRadius: "6px",
                        padding: "11px 16px",
                        fontSize: "12.5px",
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
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "8px",
                        backgroundColor: "#2081E2",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: "6px",
                        padding: "11px 16px",
                        fontSize: "12.5px",
                        fontWeight: 700,
                        textDecoration: "none",
                      }}
                    >
                      <OpenSeaLogoIcon />
                      <span>Get the Original 69 NFT on OpenSea ↗</span>
                    </a>
                  </div>
                )}

                {status === "checking" && (
                  <p
                    style={{
                      margin: "6px 0 8px",
                      fontSize: "12.5px",
                      lineHeight: 1.55,
                      color: "#555",
                    }}
                  >
                    Checking your connected wallet for an Original Sixty Nine NFT...
                  </p>
                )}

                {status === "denied" && (
                  <>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <button
                        type="button"
                        onClick={() => linkWallet("ethereum-only")}
                        style={{
                          backgroundColor: "#15803d",
                          color: "#fff",
                          border: "none",
                          borderRadius: "6px",
                          padding: "11px 16px",
                          fontSize: "12.5px",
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
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "8px",
                          backgroundColor: "#2081E2",
                          color: "#ffffff",
                          border: "none",
                          borderRadius: "6px",
                          padding: "11px 16px",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          textDecoration: "none",
                        }}
                      >
                        <OpenSeaLogoIcon />
                        <span>Get the Original 69 NFT on OpenSea ↗</span>
                      </a>
                    </div>
                    <p
                      style={{
                        margin: "14px 0 10px",
                        fontSize: "12px",
                        lineHeight: 1.5,
                        color: "#666",
                      }}
                    >
                      {reason === "server_privy_secret_required"
                        ? "NFT ownership verification is temporarily unavailable while the server completes wallet verification setup. Please try again shortly."
                        : reason === "rpc_unavailable"
                          ? "Ethereum RPC nodes are temporarily unavailable, so we could not verify Original Sixty Nine NFT ownership right now. Please try again in a moment."
                          : reason === "verification_failed"
                            ? "Could not verify your wallet right now. Please try again shortly."
                            : reason === "no_matching_chain_wallet"
                              ? "Link your Ethereum wallet holding an Original Sixty Nine NFT to unlock this page, or pick one up on OpenSea."
                              : "No Original Sixty Nine NFT was found in your connected Ethereum wallet. Link a wallet holding the NFT or get one on OpenSea to enter."}
                    </p>
                    {(reason === "rpc_unavailable" ||
                      reason === "nft_not_found" ||
                      reason === "verification_failed" ||
                      reason === "server_privy_secret_required") && (
                      <div style={{ marginBottom: "10px" }}>
                        <button
                          type="button"
                          onClick={() => {
                            if (user?.id) {
                              deleteRichMansSessionGrant(user.id, walletKey);
                            }
                            void verifyAccess();
                          }}
                          style={{
                            backgroundColor: "#f0f4f4",
                            color: "#222",
                            border: "1px solid #cfd8d8",
                            borderRadius: "6px",
                            padding: "7px 14px",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            fontFamily: "Verdana, Geneva, sans-serif",
                            cursor: "pointer",
                          }}
                        >
                          Re-check Wallet / Retry
                        </button>
                      </div>
                    )}
                    {handleLabel && (
                      <div
                        style={{
                          fontSize: "11px",
                          color: "#777",
                          backgroundColor: "#f7f7f7",
                          borderRadius: "6px",
                          padding: "8px 10px",
                        }}
                      >
                        Signed in as <strong>{handleLabel}</strong>
                        {walletAddresses.length > 0 && (
                          <div style={{ marginTop: "3px" }}>
                            Wallet{walletAddresses.length > 1 ? "s" : ""}:{" "}
                            {walletAddresses.slice(0, 2).map((a) => shortAddress(a)).join(", ")}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div style={{ marginTop: "14px", paddingTop: "10px", borderTop: "1px solid #ececec" }}>
                  <Link
                    to="/"
                    style={{
                      fontSize: "11.5px",
                      color: "#053eff",
                      fontWeight: 700,
                      textDecoration: "underline",
                    }}
                  >
                    ← Back to TopNews
                  </Link>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default RichMansNftGate;
