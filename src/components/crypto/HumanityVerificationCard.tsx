import React, { useCallback, useEffect, useState } from "react";
import { usePrivy } from "../../assets/providers/authBridge";
import {
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  HUMANITY_STATUS_UPDATED_EVENT,
  startHumanityHandScan,
  verifyGitcoinPassport,
  type HumanityVerificationStatus,
} from "../../lib/humanity";
import { isAbortError } from "../../lib/apiClient";
import { HumanityMobileQrPanel } from "../commentProtocol/HumanityMobileQrPanel";

export const HumanityVerificationCard: React.FC = () => {
  const { authenticated, getAccessToken, linkWallet } = usePrivy();
  const [status, setStatus] = useState<HumanityVerificationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [verifyingGitcoin, setVerifyingGitcoin] = useState(false);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gitcoinErrorCode, setGitcoinErrorCode] = useState<string | null>(null);

  const loadStatus = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!authenticated) {
        setStatus(null);
        setLoadError(null);
        setLoading(false);
        return;
      }
      if (silent) setChecking(true);
      else {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) return;
        const data = await fetchHumanityStatus(token, signal);
        if (!signal?.aborted) {
          if (data) {
            setLoadError(null);
            setStatus(data);
            emitHumanityStatusUpdate(data);
            if (data.humanityVerified) setShowMobileQr(false);
          } else if (!silent) {
            setLoadError("Unable to load Proof of Humanity verification status.");
          }
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!signal?.aborted && !silent) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Unable to load Proof of Humanity verification status.",
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setChecking(false);
        }
      }
    },
    [authenticated, getAccessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStatus(controller.signal, false);
    return () => controller.abort();
  }, [loadStatus]);

  useEffect(() => {
    if (!authenticated) return;
    const onStatusUpdate = (ev: Event) => {
      const next = (ev as CustomEvent<HumanityVerificationStatus>).detail;
      if (!next) return;
      setLoadError(null);
      setStatus(next);
      if (next.humanityVerified) setShowMobileQr(false);
    };
    window.addEventListener(HUMANITY_STATUS_UPDATED_EVENT, onStatusUpdate);
    return () => window.removeEventListener(HUMANITY_STATUS_UPDATED_EVENT, onStatusUpdate);
  }, [authenticated]);

  // Automatically refresh verification status when user returns to desktop tab after scanning on phone
  useEffect(() => {
    if (!authenticated || status?.humanityVerified) return;
    const onFocus = () => void loadStatus(undefined, true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [authenticated, status?.humanityVerified, loadStatus]);

  const handleStartVerification = async () => {
    if (starting) return;
    setError(null);
    setNotice(null);
    setGitcoinErrorCode(null);
    setStarting(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Sign in again to start Humanity Protocol verification.");
      await startHumanityHandScan(token, "/profile#humanity-verification");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start Humanity Protocol hand scan verification.",
      );
      setStarting(false);
    }
  };

  const handleVerifyGitcoin = async () => {
    if (verifyingGitcoin) return;
    setError(null);
    setNotice(null);
    setGitcoinErrorCode(null);
    setVerifyingGitcoin(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Sign in again to verify your Gitcoin Passport.");
      const res = await verifyGitcoinPassport(token);
      if (res.humanVerification) {
        setStatus(res.humanVerification);
        emitHumanityStatusUpdate(res.humanVerification);
      } else {
        await loadStatus(undefined, true);
      }
      setNotice(
        `✓ Gitcoin Passport verified (score ${res.score.toFixed(1)} / ${res.threshold})! Unlocked the 🪪 Gitcoin Passport badge & Prize Pool payout eligibility.`,
      );
    } catch (err: unknown) {
      const maybeCode =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code || "")
          : "";
      setGitcoinErrorCode(maybeCode || null);
      if (maybeCode === "GITCOIN_NO_ETH_WALLET") {
        linkWallet("ethereum-only");
      }
      setError(
        err instanceof Error
          ? err.message
          : "Unable to verify Gitcoin Passport right now.",
      );
    } finally {
      setVerifyingGitcoin(false);
    }
  };

  if (!authenticated || (loading && !status)) return null;
  if (!status) {
    if (!loadError) return null;
    return (
      <div
        id="humanity-verification"
        style={{
          margin: "14px 0",
          padding: "13px 14px",
          backgroundColor: "#ffffff",
          border: "1px solid #d5dede",
          borderRadius: "6px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
          boxSizing: "border-box",
        }}
      >
        <div style={{ color: "#c00", marginBottom: "8px" }}>{loadError}</div>
        <button
          type="button"
          onClick={() => void loadStatus(undefined, false)}
          style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
        >
          Retry
        </button>
      </div>
    );
  }

  const limit = status.freeCommentLimit || 100;
  const usedPct = Math.min(100, Math.round((status.commentCount / limit) * 100));
  const atLimit = !status.verified && status.commentCount >= limit;
  const humanityDone = Boolean(status.humanityVerified);
  const gitcoinDone = Boolean(status.gitcoinVerified);
  const gitcoinConfigured = status.gitcoinConfigured !== false;

  return (
    <div
      id="humanity-verification"
      style={{
        margin: "14px 0",
        padding: "13px 14px",
        backgroundColor: status.verified ? "#f4fbf7" : atLimit ? "#fff7f5" : "#ffffff",
        border: `1px solid ${status.verified ? "#a7dfc4" : atLimit ? "#f1b5a9" : "#d5dede"}`,
        borderRadius: "6px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ flex: "1 1 280px" }}>
          <div style={{ fontWeight: 700, fontSize: "12.5px", color: "#111" }}>
            🖐️ Proof of Humanity Verification (Humanity Protocol or Gitcoin Passport)
          </div>
          {status.verified ? (
            <div style={{ fontSize: "11px", color: "#0d7a4f", marginTop: "3px", lineHeight: 1.45 }}>
              ✓ Verified human — eligible for daily USDC Prize Pool payouts past {limit} comments!
              {humanityDone && gitcoinDone ? (
                <>
                  {" "}Both <strong>🖐️ Humanity Verified</strong> &amp;{" "}
                  <strong>🪪 Gitcoin Passport</strong> badges unlocked.
                </>
              ) : humanityDone ? (
                <>
                  {" "}<strong>🖐️ Humanity Verified</strong> badge unlocked
                  {status.humanityVerifiedAt
                    ? ` (${new Date(status.humanityVerifiedAt).toLocaleDateString()})`
                    : ""}
                  . You can also verify with <strong>🪪 Gitcoin Passport</strong> to earn its badge too.
                </>
              ) : (
                <>
                  {" "}<strong>🪪 Gitcoin Passport</strong> badge unlocked
                  {typeof status.gitcoinScore === "number"
                    ? ` (score ${status.gitcoinScore.toFixed(1)})`
                    : ""}
                  . You can also add a <strong>🖐️ Humanity Protocol</strong> hand scan to earn its badge too.
                </>
              )}
            </div>
          ) : (
            <>
              <div style={{ fontSize: "11px", color: atLimit ? "#9f1c1c" : "#555", marginTop: "3px", lineHeight: 1.45 }}>
                {atLimit ? (
                  <>
                    You&apos;ve posted <strong>{status.commentCount} comments</strong> (past {limit}). Verify with{" "}
                    <strong>🖐️ Humanity Protocol (hand scan)</strong> or{" "}
                    <strong>🪪 Gitcoin Passport (browser, score 20+)</strong> to stay eligible for daily USDC Prize Pool payouts.
                  </>
                ) : (
                  <>
                    <strong>
                      {status.commentCount}/{limit}
                    </strong>{" "}
                    comments ({status.remainingFreeComments} left before Proof of Humanity is needed to stay eligible for Prize Pool payouts). Verify early with{" "}
                    <strong>🖐️ Humanity Protocol</strong> or <strong>🪪 Gitcoin Passport</strong> (each unlocks its own emoji badge!).
                  </>
                )}
              </div>
              <div
                style={{
                  marginTop: "6px",
                  height: "5px",
                  maxWidth: "320px",
                  backgroundColor: "#e6ecec",
                  borderRadius: "999px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${usedPct}%`,
                    height: "100%",
                    backgroundColor: atLimit ? "#d93025" : "#053eff",
                  }}
                />
              </div>
            </>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
          {humanityDone ? (
            <span
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                color: "#0d7a4f",
                backgroundColor: "#e6f5ee",
                border: "1px solid #a7dfc4",
                borderRadius: "4px",
                padding: "4px 9px",
                whiteSpace: "nowrap",
              }}
            >
              ✓ 🖐️ Humanity Verified
            </span>
          ) : (
            <>
              <button
                type="button"
                disabled={starting || !status.humanityConfigured}
                onClick={() => void handleStartVerification()}
                title={
                  status.humanityConfigured
                    ? "Verify your palm scan via Humanity Protocol"
                    : "Humanity Protocol client credentials not configured on server yet"
                }
                style={{
                  backgroundColor: status.humanityConfigured ? "#0d7a4f" : "#99a6a6",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "4px",
                  padding: "6px 11px",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: starting
                    ? "wait"
                    : status.humanityConfigured
                      ? "pointer"
                      : "not-allowed",
                  fontFamily: "Verdana, Geneva, sans-serif",
                  whiteSpace: "nowrap",
                }}
              >
                {starting
                  ? "Opening Humanity…"
                  : status.humanityConfigured
                    ? "🖐️ Verify Hand Scan"
                    : "🖐️ Humanity Setup Pending"}
              </button>
              <button
                type="button"
                onClick={() => setShowMobileQr((prev) => !prev)}
                style={{
                  backgroundColor: "#f0f4f4",
                  color: "#222",
                  border: "1px solid #cfd8d8",
                  borderRadius: "4px",
                  padding: "5px 9px",
                  fontSize: "11px",
                  cursor: "pointer",
                  fontFamily: "Verdana, Geneva, sans-serif",
                  whiteSpace: "nowrap",
                }}
              >
                {showMobileQr ? "Hide QR" : "📱 Scan on Phone"}
              </button>
            </>
          )}

          {gitcoinDone ? (
            <span
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                color: "#053eff",
                backgroundColor: "#eef3ff",
                border: "1px solid #c9dafd",
                borderRadius: "4px",
                padding: "4px 9px",
                whiteSpace: "nowrap",
              }}
            >
              ✓ 🪪 Gitcoin Passport
              {typeof status.gitcoinScore === "number"
                ? ` (${status.gitcoinScore.toFixed(1)})`
                : ""}
            </span>
          ) : (
            <button
              type="button"
              disabled={verifyingGitcoin || !gitcoinConfigured}
              onClick={() => void handleVerifyGitcoin()}
              title={
                gitcoinConfigured
                  ? "Verify your unique human score (20+) via Gitcoin / Human Passport in your browser"
                  : "Gitcoin Passport API key not configured on server yet"
              }
              style={{
                backgroundColor: gitcoinConfigured ? "#053eff" : "#99a6a6",
                color: "#ffffff",
                border: "none",
                borderRadius: "4px",
                padding: "6px 11px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: verifyingGitcoin
                  ? "wait"
                  : gitcoinConfigured
                    ? "pointer"
                    : "not-allowed",
                fontFamily: "Verdana, Geneva, sans-serif",
                whiteSpace: "nowrap",
              }}
            >
              {verifyingGitcoin
                ? "Checking Passport…"
                : gitcoinConfigured
                  ? "🪪 Verify Gitcoin Passport"
                  : "🪪 Gitcoin Setup Pending"}
            </button>
          )}
        </div>
      </div>

      {!humanityDone && showMobileQr ? (
        <HumanityMobileQrPanel
          checking={checking}
          onCheckStatus={() => void loadStatus(undefined, true)}
        />
      ) : null}

      {notice ? (
        <div style={{ marginTop: "8px", fontSize: "11px", color: "#0d7a4f", fontWeight: 700 }}>
          {notice}
        </div>
      ) : null}

      {error ? (
        <div style={{ marginTop: "8px", fontSize: "11px", color: "#c00", lineHeight: 1.45 }}>
          {error}
          {gitcoinErrorCode === "GITCOIN_SCORE_TOO_LOW" ? (
            <>
              {" "}
              <a
                href="https://app.passport.xyz"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#053eff", fontWeight: 700, textDecoration: "underline" }}
              >
                Open app.passport.xyz →
              </a>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
