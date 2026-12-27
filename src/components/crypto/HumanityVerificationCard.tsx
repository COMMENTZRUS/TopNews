import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import {
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  HUMANITY_STATUS_UPDATED_EVENT,
  type HumanityVerificationStatus,
} from "../../lib/humanity";
import { isAbortError } from "../../lib/apiClient";
import {
  GITCOIN_PASSPORT_APP_URL,
  runGitcoinPassportVerify,
  runHumanityHandScanStart,
  setCachedHumanityStatus,
  shouldShowGitcoinPassportLink,
  useResetOnPageShow,
} from "../../lib/pohClient";
import { HumanityMobileQrPanel } from "../commentProtocol/HumanityMobileQrPanel";

export const HumanityVerificationCard: React.FC = () => {
  const { authenticated, user, getAccessToken, linkWallet } = usePrivy();
  const { search } = useLocation();
  const userId = user?.id || "";
  const [status, setStatus] = useState<HumanityVerificationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [verifyingGitcoin, setVerifyingGitcoin] = useState(false);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [awaitingVerifyReturn, setAwaitingVerifyReturn] = useState(false);
  const [highlightCard, setHighlightCard] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gitcoinErrorCode, setGitcoinErrorCode] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const verifyBtnRef = useRef<HTMLButtonElement | null>(null);
  const handledVerifyParamRef = useRef(false);
  const highlightTimerRef = useRef<number | null>(null);
  const lastPollAtRef = useRef(0);

  const wantsVerifyHuman = useMemo(
    () => new URLSearchParams(search).get("verifyHuman") === "1",
    [search],
  );

  // Reset stuck redirect button state if user navigates back via bfcache.
  useResetOnPageShow(useCallback(() => setStarting(false), []));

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
            if (userId) setCachedHumanityStatus(userId, data);
            emitHumanityStatusUpdate(data);
            if (data.humanityVerified) {
              setShowMobileQr(false);
              setAwaitingVerifyReturn(false);
            }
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
    [authenticated, userId, getAccessToken],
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
      if (next.humanityVerified) {
        setShowMobileQr(false);
        setAwaitingVerifyReturn(false);
      }
    };
    window.addEventListener(HUMANITY_STATUS_UPDATED_EVENT, onStatusUpdate);
    return () => window.removeEventListener(HUMANITY_STATUS_UPDATED_EVENT, onStatusUpdate);
  }, [authenticated]);

  // Clear highlight timer strictly on unmount so intermediate status updates don't strand highlightCard=true (L-9).
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, []);

  // Handle `/profile?verifyHuman=1#humanity-verification` deep-link from Mobile QR panel.
  useEffect(() => {
    if (!authenticated || !wantsVerifyHuman || loading || !status) return;
    if (handledVerifyParamRef.current) return;
    handledVerifyParamRef.current = true;

    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightCard(true);
    if (!status.humanityVerified) {
      setNotice(
        "Tap 🖐️ Verify Hand Scan below to finish Humanity Protocol verification on this device.",
      );
      verifyBtnRef.current?.focus();
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightCard(false);
    }, 4000);
  }, [authenticated, wantsVerifyHuman, loading, status]);

  // Poll on focus / visibilitychange ONLY while actively awaiting an external hand scan
  // (QR panel open or hand scan started) — never unconditionally on every window focus.
  useEffect(() => {
    const hasPendingVerification = showMobileQr || awaitingVerifyReturn;
    if (!authenticated || !hasPendingVerification || status?.humanityVerified) return;

    const triggerPoll = () => {
      const now = Date.now();
      if (now - lastPollAtRef.current < 2_000) return;
      lastPollAtRef.current = now;
      void loadStatus(undefined, true);
    };
    const onFocus = () => triggerPoll();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerPoll();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authenticated, showMobileQr, awaitingVerifyReturn, status?.humanityVerified, loadStatus]);

  const handleStartVerification = async () => {
    if (starting) return;
    setError(null);
    setNotice(null);
    setGitcoinErrorCode(null);
    setStarting(true);
    setAwaitingVerifyReturn(true);
    const res = await runHumanityHandScanStart({
      getAccessToken,
      returnTo: "/profile#humanity-verification",
      authErrorMessage: "Sign in again to start Humanity Protocol verification.",
    });
    if (!res.ok) {
      setError(res.message);
      setStarting(false);
      setAwaitingVerifyReturn(false);
    }
  };

  const handleVerifyGitcoin = async () => {
    if (verifyingGitcoin) return;
    setError(null);
    setNotice(null);
    setGitcoinErrorCode(null);
    setVerifyingGitcoin(true);
    try {
      const res = await runGitcoinPassportVerify({
        getAccessToken,
        linkWallet,
        userId,
        onStatusUpdate: (next) => setStatus(next),
        onRefreshFallback: () => loadStatus(undefined, true),
      });
      if (res.ok) {
        setNotice(res.notice);
      } else {
        setGitcoinErrorCode(res.code);
        setError(res.message);
      }
    } finally {
      setVerifyingGitcoin(false);
    }
  };

  if (!authenticated) return null;

  // Always render an outer container with `id="humanity-verification"` even while loading
  // so `#humanity-verification` anchor scrolling never races against initial data fetch.
  if (loading && !status) {
    return (
      <div
        ref={cardRef}
        id="humanity-verification"
        style={{
          margin: "14px 0",
          padding: "13px 14px",
          backgroundColor: "#ffffff",
          border: "1px solid #d5dede",
          borderRadius: "6px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
          color: "#828282",
          boxSizing: "border-box",
        }}
      >
        Loading Proof of Humanity verification status...
      </div>
    );
  }

  if (!status) {
    return (
      <div
        ref={cardRef}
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
        <div style={{ color: "#c00", marginBottom: "8px" }}>
          {loadError || "Unable to load Proof of Humanity verification status."}
        </div>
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
      ref={cardRef}
      id="humanity-verification"
      style={{
        margin: "14px 0",
        padding: "13px 14px",
        backgroundColor: status.verified ? "#f4fbf7" : atLimit ? "#fff7f5" : "#ffffff",
        border: highlightCard
          ? "2px solid #0d7a4f"
          : `1px solid ${status.verified ? "#a7dfc4" : atLimit ? "#f1b5a9" : "#d5dede"}`,
        boxShadow: highlightCard ? "0 0 0 3px rgba(13, 122, 79, 0.16)" : undefined,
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
                ref={verifyBtnRef}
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
                disabled={!status.humanityConfigured}
                onClick={() => setShowMobileQr((prev) => !prev)}
                title={
                  status.humanityConfigured
                    ? "Open QR code to scan on your phone"
                    : "Humanity Protocol client credentials not configured on server yet"
                }
                style={{
                  backgroundColor: "#f0f4f4",
                  color: status.humanityConfigured ? "#222" : "#888",
                  border: "1px solid #cfd8d8",
                  borderRadius: "4px",
                  padding: "5px 9px",
                  fontSize: "11px",
                  cursor: status.humanityConfigured ? "pointer" : "not-allowed",
                  opacity: status.humanityConfigured ? 1 : 0.6,
                  fontFamily: "Verdana, Geneva, sans-serif",
                  whiteSpace: "nowrap",
                }}
              >
                {showMobileQr && status.humanityConfigured ? "Hide QR" : "📱 Scan on Phone"}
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

      {!humanityDone && showMobileQr && status.humanityConfigured ? (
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
          {shouldShowGitcoinPassportLink(gitcoinErrorCode) ? (
            <>
              {" "}
              <a
                href={GITCOIN_PASSPORT_APP_URL}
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
