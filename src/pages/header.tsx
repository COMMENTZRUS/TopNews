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
          <Link style={{ color: "white" }} to="/notifications">
            alerts{unreadAlerts > 0 ? `(${unreadAlerts})` : ""}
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
