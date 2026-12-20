import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "../../assets/providers/authBridge";
import { isAbortError } from "../../lib/apiClient";
import {
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  HUMANITY_STATUS_UPDATED_EVENT,
  startHumanityHandScan,
  verifyGitcoinPassport,
  type HumanityVerificationStatus,
} from "../../lib/humanity";
import { HumanityMobileQrPanel } from "./HumanityMobileQrPanel";

let cachedStatus: { userId: string; fetchedAt: number; status: HumanityVerificationStatus } | null =
  null;
const CACHE_TTL_MS = 30_000;

export function HumanityPayoutPrompt({ compact = false }: { compact?: boolean }) {
  const { authenticated, user, getAccessToken, linkWallet } = usePrivy();
  const userId = user?.id || "";

  const [status, setStatus] = useState<HumanityVerificationStatus | null>(() => {
    if (
      userId &&
      cachedStatus &&
      cachedStatus.userId === userId &&
      Date.now() - cachedStatus.fetchedAt < CACHE_TTL_MS
    ) {
      return cachedStatus.status;
    }
    return null;
  });
  const [starting, setStarting] = useState(false);
  const [verifyingGitcoin, setVerifyingGitcoin] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gitcoinErrorCode, setGitcoinErrorCode] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    if (!authenticated || !userId) return;
    setChecking(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const data = await fetchHumanityStatus(token);
      if (data) {
        cachedStatus = { userId, fetchedAt: Date.now(), status: data };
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
      cachedStatus = { userId, fetchedAt: Date.now(), status: next };
      setStatus(next);
    };
    window.addEventListener(HUMANITY_STATUS_UPDATED_EVENT, onUpdate);

    if (
      cachedStatus &&
      cachedStatus.userId === userId &&
      Date.now() - cachedStatus.fetchedAt < CACHE_TTL_MS
    ) {
      setStatus(cachedStatus.status);
      return () => window.removeEventListener(HUMANITY_STATUS_UPDATED_EVENT, onUpdate);
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const data = await fetchHumanityStatus(token, controller.signal);
        if (!controller.signal.aborted && data) {
          cachedStatus = { userId, fetchedAt: Date.now(), status: data };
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
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Sign in again to verify with Humanity Protocol.");
      await startHumanityHandScan(token);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to start Humanity Protocol hand scan.",
      );
      setStarting(false);
    }
  };

  const handleVerifyGitcoin = async () => {
    if (verifyingGitcoin) return;
    setError(null);
    setGitcoinErrorCode(null);
    setVerifyingGitcoin(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error("Sign in again to verify your Gitcoin Passport.");
      const res = await verifyGitcoinPassport(token);
      if (res.humanVerification) {
        cachedStatus = { userId, fetchedAt: Date.now(), status: res.humanVerification };
        setStatus(res.humanVerification);
        emitHumanityStatusUpdate(res.humanVerification);
      } else {
        await refreshStatus();
      }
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
            onClick={() => setShowMobileQr((prev) => !prev)}
            style={{
              padding: "4px 9px",
              backgroundColor: "#ffffff",
              color: "#4a3500",
              border: "1px solid #d9b86c",
              borderRadius: "4px",
              fontSize: "10.5px",
              cursor: "pointer",
              fontFamily: "Verdana, Geneva, sans-serif",
              whiteSpace: "nowrap",
            }}
          >
            {showMobileQr ? "Hide QR" : "📱 Scan on Phone"}
          </button>
        </div>
      </div>
      {showMobileQr ? (
        <HumanityMobileQrPanel
          checking={checking}
          onCheckStatus={() => void refreshStatus()}
        />
      ) : null}
      {error ? (
        <div style={{ color: "#c00", marginTop: "4px" }}>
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
}
