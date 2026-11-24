import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useLogin, usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import Popup from "./usernamePopup";

function HeaderMain() {
  const { logout, authenticated, user } = usePrivy();
  const { username, usernameMissing, resolveUsername } = useViewerSession();
  const { isPopupOpen, setPopupOpen } = usePopup();

  const { login } = useLogin({
    onComplete: () => {
      void resolveUsername();
    },
  });

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error("Error during logout:", error);
    }
  };

  useEffect(() => {
    if (authenticated && usernameMissing && !username) {
      setPopupOpen(true);
    }
  }, [authenticated, usernameMissing, username, setPopupOpen]);

  return (
    <>
      {isPopupOpen && <Popup />}{" "}
      <Link style={{ color: "white" }} to="/">
        TopNews |
      </Link>{" "}
      {authenticated && user ? (
        <Link style={{ color: "white" }} to="/profile">
          {username || user?.wallet?.address} |
        </Link>
      ) : (
        ""
      )}{" "}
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
