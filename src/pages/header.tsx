import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useLogin, usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { getApiBase } from "../lib/apiBase";
import Popup from "./usernamePopup";

function HeaderMain() {
  const { logout, authenticated, user, getAccessToken } = usePrivy();
  const { username, usernameMissing, emailMissing, resolveUsername } = useViewerSession();
  const { isPopupOpen, setPopupOpen } = usePopup();
  const [unreadAlerts, setUnreadAlerts] = useState(0);

  const { login } = useLogin({
    onComplete: () => {
      void resolveUsername();
    },
  });

  const handleLogout = async () => {
    try {
      await logout();
      setUnreadAlerts(0);
    } catch (error) {
      console.error("Error during logout:", error);
    }
  };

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
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const res = await fetch(`${getApiBase()}/notifications/summary`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          unreadNotifications?: number;
        };
        if (!controller.signal.aborted) {
          setUnreadAlerts(Number(data?.unreadNotifications ?? 0));
        }
      } catch {
        /* ignore */
      }
    })();
    return () => controller.abort();
  }, [authenticated, user?.id, getAccessToken]);

  return (
    <>
      {isPopupOpen && <Popup />}{" "}
      <Link style={{ color: "white" }} to="/">
        TopNews
      </Link>{" "}
      |{" "}
      {authenticated && user ? (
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
          <Link style={{ color: "white" }} to="/profile">
            {username || user?.email?.address || user?.wallet?.address}
          </Link>{" "}
          |{" "}
        </>
      ) : (
        ""
      )}
      {authenticated ? (
        <a style={{ color: "white", cursor: "pointer" }} onClick={handleLogout}>
          logout
        </a>
      ) : (
        <a style={{ color: "white", cursor: "pointer" }} onClick={login}>
          Connect
        </a>
      )}
    </>
  );
}

export default HeaderMain;
