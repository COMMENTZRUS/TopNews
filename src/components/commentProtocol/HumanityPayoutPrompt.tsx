import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "../../assets/providers/authBridge";
import { isAbortError } from "../../lib/apiClient";
import {
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  HUMANITY_STATUS_UPDATED_EVENT,
  type HumanityVerificationStatus,
} from "../../lib/humanity";
import {
  getCachedHumanityStatus,
  GITCOIN_PASSPORT_APP_URL,
  invalidateHumanityStatusCache,
  runGitcoinPassportVerify,
  runHumanityHandScanStart,
  setCachedHumanityStatus,
  shouldShowGitcoinPassportLink,
  useResetOnPageShow,
} from "../../lib/pohClient";
import { HumanityMobileQrPanel } from "./HumanityMobileQrPanel";

// eslint-disable-next-line react-refresh/only-export-components
export { invalidateHumanityStatusCache };

export function HumanityPayoutPrompt({ compact = false }: { compact?: boolean }) {
  const { authenticated, user, getAccessToken, linkWallet } = usePrivy();
  const userId = user?.id || "";

  const [status, setStatus] = useState<HumanityVerificationStatus | null>(() =>
    getCachedHumanityStatus(userId),
  );
  const [starting, setStarting] = useState(false);
  const [verifyingGitcoin, setVerifyingGitcoin] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gitcoinErrorCode, setGitcoinErrorCode] = useState<string | null>(null);

  useResetOnPageShow(useCallback(() => setStarting(false), []));

  const refreshStatus = useCallback(async () => {
    if (!authenticated || !userId) return;
    setChecking(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const data = await fetchHumanityStatus(token);
      if (data) {
        setCachedHumanityStatus(userId, data);
        setStatus(data);
        emitHumanityStatusUpdate(data);
        if (data.verified) setShowMobileQr(false);
      }
    } catch {
      /* ignore transient refresh failure */
    } finally {
      setChecking(false);
    }
  }, [authenticated, userId, getAccessToken]);

  useEffect(() => {
    if (!authenticated || !userId) {
      setStatus(null);
      return;
    }

    const onUpdate = (ev: Event) => {
      const next = (ev as CustomEvent<HumanityVerificationStatus>).detail;
      if (!next) return;
      setCachedHumanityStatus(userId, next);
      setStatus(next);
    };
    window.addEventListener(HUMANITY_STATUS_UPDATED_EVENT, onUpdate);

    const cached = getCachedHumanityStatus(userId);
    if (cached) {
      setStatus(cached);
      return () => window.removeEventListener(HUMANITY_STATUS_UPDATED_EVENT, onUpdate);
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const data = await fetchHumanityStatus(token, controller.signal);
        if (!controller.signal.aborted && data) {
          setCachedHumanityStatus(userId, data);
          setStatus(data);
        }
      } catch (err) {
        if (isAbortError(err)) return;
      }
    })();

    return () => {
      controller.abort();
      window.removeEventListener(HUMANITY_STATUS_UPDATED_EVENT, onUpdate);
    };
  }, [authenticated, userId, getAccessToken]);

  // Auto-refresh verification status when returning from mobile hand scan while QR panel is open
  useEffect(() => {
    if (!authenticated || !showMobileQr || status?.verified) return;
    const onFocus = () => void refreshStatus();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshStatus();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authenticated, showMobileQr, status?.verified, refreshStatus]);

  if (!authenticated || !status) return null;

  const limit = status.freeCommentLimit || 100;
  const shouldPrompt =
    !status.verified &&
    (status.promptHumanityVerification || status.commentCount >= limit);

  if (!shouldPrompt) return null;

  const gitcoinConfigured = status.gitcoinConfigured !== false;

  const handleVerify = async () => {
    if (starting) return;
    setError(null);
    setGitcoinErrorCode(null);
    setStarting(true);
    const res = await runHumanityHandScanStart({
      getAccessToken,
      authErrorMessage: "Sign in again to verify with Humanity Protocol.",
    });
    if (!res.ok) {
      setError(res.message);
      setStarting(false);
    }
  };

  const handleVerifyGitcoin = async () => {
    if (verifyingGitcoin) return;
    setError(null);
    setGitcoinErrorCode(null);
    setVerifyingGitcoin(true);
    try {
      const res = await runGitcoinPassportVerify({
        getAccessToken,
        linkWallet,
        userId,
        onStatusUpdate: (next) => setStatus(next),
        onRefreshFallback: refreshStatus,
      });
      if (!res.ok) {
        setGitcoinErrorCode(res.code);
        setError(res.message);
      }
    } finally {
      setVerifyingGitcoin(false);
    }
  };

  return (
    <div
      style={{
        marginTop: compact ? "6px" : "10px",
        padding: compact ? "7px 9px" : "9px 11px",
        maxWidth: "660px",
        backgroundColor: "#fffaf0",
        border: "1px solid #e6c677",
        borderRadius: "5px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: compact ? "10.5px" : "11px",
        color: "#4a3500",
        lineHeight: 1.45,
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ flex: "1 1 280px" }}>
          <strong>🖐️ Proof of Humanity needed for Prize Pool payouts</strong>
          <div>
            You&apos;ve posted <strong>{status.commentCount} comments</strong> (past {limit}). You can keep commenting — verify with{" "}
            <strong>🖐️ Humanity Protocol (hand scan)</strong> or{" "}
            <strong>🪪 Gitcoin Passport (browser, score 20+)</strong> to stay eligible for daily USDC Prize Pool payouts.
          </div>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            disabled={starting || !status.humanityConfigured}
            onClick={() => void handleVerify()}
            style={{
              padding: "5px 10px",
              backgroundColor: status.humanityConfigured ? "#0d7a4f" : "#99a6a6",
              color: "#ffffff",
              border: "none",
              borderRadius: "4px",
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
            {starting ? "Opening Humanity…" : "🖐️ Verify Hand Scan"}
          </button>
          <button
            type="button"
            disabled={verifyingGitcoin || !gitcoinConfigured}
            onClick={() => void handleVerifyGitcoin()}
            style={{
              padding: "5px 10px",
              backgroundColor: gitcoinConfigured ? "#053eff" : "#99a6a6",
              color: "#ffffff",
              border: "none",
              borderRadius: "4px",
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
            {verifyingGitcoin ? "Checking Passport…" : "🪪 Verify Gitcoin Passport"}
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
              padding: "4px 9px",
              backgroundColor: "#ffffff",
              color: status.humanityConfigured ? "#4a3500" : "#999",
              border: "1px solid #d9b86c",
              borderRadius: "4px",
              fontSize: "10.5px",
              cursor: status.humanityConfigured ? "pointer" : "not-allowed",
              opacity: status.humanityConfigured ? 1 : 0.6,
              fontFamily: "Verdana, Geneva, sans-serif",
              whiteSpace: "nowrap",
            }}
          >
            {showMobileQr && status.humanityConfigured ? "Hide QR" : "📱 Scan on Phone"}
          </button>
        </div>
      </div>
      {showMobileQr && status.humanityConfigured ? (
        <HumanityMobileQrPanel
          checking={checking}
          onCheckStatus={() => void refreshStatus()}
        />
      ) : null}
      {error ? (
        <div style={{ color: "#c00", marginTop: "4px" }}>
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
}
