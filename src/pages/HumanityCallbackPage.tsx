import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { HnPageShell, TopNewsBoardNavLinks } from "../components/layout/HnPageShell";
import {
  completeHumanityCallback,
  emitHumanityStatusUpdate,
  fetchHumanityStatus,
  isSafeRelativeReturnTo,
  type HumanityCallbackResult,
} from "../lib/humanity";
import {
  extractPohErrorCode,
  invalidateHumanityStatusCache,
  runHumanityHandScanStart,
  setCachedHumanityStatus,
  useResetOnPageShow,
} from "../lib/pohClient";

export default function HumanityCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { ready, authenticated, user, login, getAccessToken } = usePrivy();

  const code = (searchParams.get("code") || "").trim();
  const state = (searchParams.get("state") || "").trim();
  const oauthError = (searchParams.get("error") || "").trim();
  const oauthErrorDesc = (searchParams.get("error_description") || "").trim();

  const [status, setStatus] = useState<"loading" | "success" | "error" | "auth_required">(
    "loading",
  );
  const [result, setResult] = useState<HumanityCallbackResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const submittedRef = useRef<string | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const userIdRef = useRef<string | undefined>(user?.id);
  userIdRef.current = user?.id;
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useResetOnPageShow(useCallback(() => setRetrying(false), []));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (oauthError) {
      setStatus("error");
      setErrorMessage(
        oauthErrorDesc || `Humanity Protocol returned an error: ${oauthError}`,
      );
      return;
    }

    if (!code || !state) {
      setStatus("error");
      setErrorMessage(
        "Missing Humanity Protocol authorization code or state. Please start hand scan verification again from your Profile.",
      );
      return;
    }

    if (!ready) return;

    if (!authenticated) {
      setStatus("auth_required");
      return;
    }

    const callbackKey = `${code}:${state}`;
    if (submittedRef.current === callbackKey) return;
    submittedRef.current = callbackKey;
    setStatus("loading");
    setErrorMessage(null);
    setErrorCode(null);

    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }

    void (async () => {
      try {
        const token = await getAccessTokenRef.current();
        if (!mountedRef.current || submittedRef.current !== callbackKey) return;
        if (!token) {
          submittedRef.current = null;
          setStatus("auth_required");
          return;
        }
        const data = await completeHumanityCallback(token, code, state);
        if (!mountedRef.current || submittedRef.current !== callbackKey) return;

        // Bust the 30s HumanityPayoutPrompt cache immediately and broadcast fresh status.
        invalidateHumanityStatusCache();
        const freshStatus = await fetchHumanityStatus(token).catch(() => null);
        if (!mountedRef.current || submittedRef.current !== callbackKey) return;
        if (freshStatus) {
          const activeUserId = userIdRef.current;
          if (activeUserId) setCachedHumanityStatus(activeUserId, freshStatus);
          emitHumanityStatusUpdate(freshStatus);
        }

        setResult(data);
        setStatus("success");
        const dest = isSafeRelativeReturnTo(data.returnTo)
          ? data.returnTo
          : "/profile/badges";
        if (redirectTimerRef.current !== null) {
          window.clearTimeout(redirectTimerRef.current);
        }
        redirectTimerRef.current = window.setTimeout(() => {
          redirectTimerRef.current = null;
          if (mountedRef.current && submittedRef.current === callbackKey) {
            navigateRef.current(dest, { replace: true });
          }
        }, 1800);
      } catch (err: unknown) {
        if (!mountedRef.current || submittedRef.current !== callbackKey) return;
        setStatus("error");
        setErrorCode(extractPohErrorCode(err));
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Could not complete Humanity Protocol verification.",
        );
      }
    })();
  }, [ready, authenticated, code, state, oauthError, oauthErrorDesc]);

  const safeDest = isSafeRelativeReturnTo(result?.returnTo)
    ? result.returnTo
    : "/profile/badges";

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    const token = await getAccessToken().catch(() => null);
    if (!mountedRef.current) return;
    if (!token) {
      setRetrying(false);
      login();
      return;
    }
    const res = await runHumanityHandScanStart({
      getAccessToken: async () => token,
      returnTo: "/profile/badges",
    });
    if (!mountedRef.current) return;
    if (!res.ok) {
      setErrorMessage(res.message);
      setRetrying(false);
    }
  };

  return (
    <HnPageShell
      accentColor="#0d7a4f"
      footerMode="compact"
      navLeft={<TopNewsBoardNavLinks />}
      contentStyle={{
        padding: "20px 16px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
      }}
    >
      <div
        style={{
          maxWidth: "560px",
          margin: "12px auto",
          padding: "18px",
          backgroundColor: "#ffffff",
          border: "1px solid #d5dede",
          borderRadius: "6px",
        }}
      >
        <div style={{ fontSize: "15px", fontWeight: 700, marginBottom: "10px", color: "#111" }}>
          🖐️ Humanity Protocol Hand Scan Verification
        </div>

        {status === "loading" && (
          <div style={{ color: "#444", lineHeight: 1.5 }}>
            Verifying your Humanity Protocol palm scan credential…
          </div>
        )}

        {status === "auth_required" && (
          <div>
            <p style={{ color: "#444", lineHeight: 1.5, marginTop: 0 }}>
              Sign in to your TopNews account to finish linking your Humanity Protocol hand scan verification.
            </p>
            <button
              type="button"
              onClick={login}
              style={{
                padding: "7px 14px",
                backgroundColor: "#053eff",
                color: "#fff",
                border: "none",
                borderRadius: "4px",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Connect Account
            </button>
          </div>
        )}

        {status === "success" && (
          <div>
            <div
              style={{
                padding: "10px 12px",
                backgroundColor: "#e6f5ee",
                border: "1px solid #a7dfc4",
                borderRadius: "5px",
                color: "#0d7a4f",
                fontWeight: 700,
                marginBottom: "10px",
              }}
            >
              ✓ Hand scan verified! Your Prize Pool payout eligibility and 🖐️ Humanity Verified badge are now unlocked.
            </div>
            <div style={{ fontSize: "11px", color: "#666" }}>
              Redirecting you back…{" "}
              <Link
                to={safeDest}
                style={{ color: "#053eff", textDecoration: "underline" }}
              >
                Continue now →
              </Link>
            </div>
          </div>
        )}

        {status === "error" && (
          <div>
            <div
              style={{
                padding: "10px 12px",
                backgroundColor: "#fff1f1",
                border: "1px solid #f5c2c2",
                borderRadius: "5px",
                color: "#9f1c1c",
                lineHeight: 1.5,
                marginBottom: "12px",
              }}
            >
              {errorMessage || "Verification could not be completed."}
            </div>

            {errorCode === "HUMANITY_PALM_NOT_VERIFIED" && (
              <p style={{ fontSize: "11px", color: "#444", lineHeight: 1.5, marginTop: 0 }}>
                To complete your hand scan, open{" "}
                <a
                  href="https://app.humanity.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#053eff", fontWeight: 700 }}
                >
                  Humanity Protocol (app.humanity.org)
                </a>
                , finish your palm scan enrollment, then click Retry below.{" "}
                <strong>Device not supported by the Humanity app?</strong> You can verify right in your browser with{" "}
                <Link
                  to="/profile#humanity-verification"
                  style={{ color: "#0d7a4f", fontWeight: 700, textDecoration: "underline" }}
                >
                  🪪 Gitcoin Passport
                </Link>{" "}
                instead.
              </p>
            )}

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetry()}
                style={{
                  padding: "6px 12px",
                  backgroundColor: "#053eff",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: retrying ? "wait" : "pointer",
                }}
              >
                {retrying ? "Redirecting..." : "🖐️ Retry Hand Scan Verification"}
              </button>
              <Link
                to="/profile/badges"
                style={{ fontSize: "11px", color: "#555", textDecoration: "underline" }}
              >
                Back to Profile
              </Link>
            </div>
          </div>
        )}
      </div>
    </HnPageShell>
  );
}
