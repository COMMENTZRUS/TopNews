import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useLogin, usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { apiFetch } from "../lib/apiClient";
import Popup from "./usernamePopup";

export const NOTIFICATIONS_UPDATED_EVENT = "topnews:notifications-updated";

function HeaderMain() {
  const { authenticated, user, getAccessToken } = usePrivy();
  const { username, usernameLoading, usernameMissing, emailMissing, resolveUsername } = useViewerSession();
  const { isPopupOpen, setPopupOpen } = usePopup();
  const [unreadAlerts, setUnreadAlerts] = useState(0);

  const { login } = useLogin({
    onComplete: () => {
      void resolveUsername();
    },
  });

  useEffect(() => {
    if (authenticated && ((usernameMissing && !username) || emailMissing)) {
      setPopupOpen(true);
    }
  }, [authenticated, usernameMissing, username, emailMissing, setPopupOpen]);

  useEffect(() => {
    if (!authenticated || !user?.id) {
      setUnreadAlerts(0);
      return;
    }
    let cancelled = false;
    let inFlight = false;
    let lastFetchAt = 0;
    const FOCUS_DEBOUNCE_MS = 10_000;

    const fetchSummary = async (force = false) => {
      const now = Date.now();
      if (inFlight) return;
      if (!force && now - lastFetchAt < FOCUS_DEBOUNCE_MS) return;
      inFlight = true;
      lastFetchAt = now;
      try {
        const token = await getAccessToken();
        if (!token || cancelled) return;
        const res = await apiFetch("/notifications/summary", {
          token,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          unreadNotifications?: number;
        };
        if (!cancelled) {
          setUnreadAlerts(Number(data?.unreadNotifications ?? 0));
        }
      } catch {
        /* ignore */
      } finally {
        inFlight = false;
      }
    };

    void fetchSummary(true);
    const onActive = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void fetchSummary(false);
    };
    const onNotificationsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadAlerts(Math.max(0, detail.unreadCount));
      } else {
        void fetchSummary(true);
      }
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchSummary(true);
    }, 60_000);
    document.addEventListener("visibilitychange", onActive);
    window.addEventListener("focus", onActive);
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onActive);
      window.removeEventListener("focus", onActive);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onNotificationsUpdated);
    };
  }, [authenticated, user?.id, getAccessToken]);

  const isIdentityFallback =
    !username && !(usernameLoading || !usernameMissing) && Boolean(user?.email?.address || user?.wallet?.address);
  const profileLabel =
    username ||
    (usernameLoading || !usernameMissing
      ? "profile"
      : user?.email?.address || user?.wallet?.address || "profile");

  return (
    <>
      {isPopupOpen && <Popup />}{" "}
      <Link style={{ color: "white" }} to="/">
        TopNews
      </Link>{" "}
      |{" "}
      {authenticated ? (
        <>
          <Link
            to="/notifications"
            title={
              unreadAlerts > 0
                ? `${unreadAlerts} unread notification${unreadAlerts === 1 ? "" : "s"}`
                : "Notifications"
            }
            aria-label={
              unreadAlerts > 0
                ? `Notifications (${unreadAlerts} unread)`
                : "Notifications"
            }
            style={{
              color: "white",
              textDecoration: "none",
              position: "relative",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              lineHeight: 1,
              verticalAlign: "middle",
              padding: "0 2px",
            }}
          >
            <span aria-hidden="true" style={{ fontSize: "12px", lineHeight: 1 }}>
              🔔
            </span>
            {unreadAlerts > 0 && (
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: "-2px",
                  right: "-2px",
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  backgroundColor: "#ff2d20",
                  border: "1px solid #ffffff",
                  boxSizing: "border-box",
                  pointerEvents: "none",
                }}
              />
            )}
          </Link>{" "}
          |{" "}
          <Link
            style={{ color: "white" }}
            to="/profile"
            title={isIdentityFallback ? "Profile" : profileLabel}
            data-clarity-mask={isIdentityFallback ? "true" : undefined}
            data-ftdp-ignore="true"
          >
            {profileLabel}
          </Link>
        </>
      ) : (
        <button
          type="button"
          onClick={login}
          style={{
            color: "white",
            cursor: "pointer",
            background: "none",
            border: "none",
            padding: 0,
            font: "inherit",
          }}
        >
          Connect
        </button>
      )}
    </>
  );
}

export default HeaderMain;
