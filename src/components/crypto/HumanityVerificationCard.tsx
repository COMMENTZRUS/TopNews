import React, { useCallback, useEffect, useState } from "react";
import { usePrivy } from "../../assets/providers/authBridge";
import {
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  startHumanityHandScan,
  type HumanityVerificationStatus,
} from "../../lib/humanity";
import { isAbortError } from "../../lib/apiClient";
import { HumanityMobileQrPanel } from "../commentProtocol/HumanityMobileQrPanel";

export const HumanityVerificationCard: React.FC = () => {
  const { authenticated, getAccessToken } = usePrivy();
  const [status, setStatus] = useState<HumanityVerificationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!authenticated) {
        setStatus(null);
        setLoading(false);
        return;
      }
      if (silent) setChecking(true);
      else setLoading(true);
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) return;
        const data = await fetchHumanityStatus(token, signal);
        if (!signal?.aborted && data) {
          setStatus(data);
          emitHumanityStatusUpdate(data);
          if (data.verified) setShowMobileQr(false);
        }
      } catch (err) {
        if (isAbortError(err)) return;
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

  // Automatically refresh verification status when user returns to desktop tab after scanning on phone
  useEffect(() => {
    if (!authenticated || status?.verified) return;
    const onFocus = () => void loadStatus(undefined, true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [authenticated, status?.verified, loadStatus]);

  const handleStartVerification = async () => {
    if (starting) return;
    setError(null);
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

  if (!authenticated || (loading && !status)) return null;
  if (!status) return null;

  const limit = status.freeCommentLimit || 100;
  const usedPct = Math.min(100, Math.round((status.commentCount / limit) * 100));
  const atLimit = !status.verified && status.commentCount >= limit;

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
        <div style={{ flex: "1 1 260px" }}>
          <div style={{ fontWeight: 700, fontSize: "12.5px", color: "#111" }}>
            🖐️ Humanity Protocol Verification
          </div>
          {status.verified ? (
            <div style={{ fontSize: "11px", color: "#0d7a4f", marginTop: "3px" }}>
              ✓ Palm scan verified — eligible for daily USDC Prize Pool payouts &amp; the{" "}
              <strong>🖐️ Humanity Verified</strong> badge.
              {status.humanityVerifiedAt
                ? ` (Verified ${new Date(status.humanityVerifiedAt).toLocaleDateString()})`
                : ""}
            </div>
          ) : (
            <>
              <div style={{ fontSize: "11px", color: atLimit ? "#9f1c1c" : "#555", marginTop: "3px", lineHeight: 1.45 }}>
                {atLimit ? (
                  <>
                    You&apos;ve posted <strong>{status.commentCount} comments</strong> (past {limit}). Add{" "}
                    <strong>Proof of Humanity (hand scan)</strong> to continue being eligible for daily USDC Prize Pool payouts and unlock the{" "}
                    <strong>🖐️ Humanity Verified</strong> badge.
                  </>
                ) : (
                  <>
                    <strong>
                      {status.commentCount}/{limit}
                    </strong>{" "}
                    comments ({status.remainingFreeComments} left before Proof of Humanity is needed to stay eligible for Prize Pool payouts). Verify early with{" "}
                    <strong>Humanity Protocol</strong> to lock in payout eligibility and earn the{" "}
                    <strong>🖐️ Humanity Verified</strong> badge.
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

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {status.verified ? (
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
              ✓ Hand Scan Verified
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
                  padding: "6px 12px",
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
                  padding: "5px 10px",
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
        </div>
      </div>

      {!status.verified && showMobileQr ? (
        <HumanityMobileQrPanel
          checking={checking}
          onCheckStatus={() => void loadStatus(undefined, true)}
        />
      ) : null}

      {error ? (
        <div style={{ marginTop: "8px", fontSize: "11px", color: "#c00" }}>{error}</div>
      ) : null}
    </div>
  );
};
