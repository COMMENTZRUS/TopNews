import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Popup.css";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { getApiBase } from "../lib/apiBase";

interface UserResponse {
  id: string;
  username: string;
  privyId: string;
}

const Popup: React.FC = () => {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const { isPopupOpen, setPopupOpen, usernameInput, setUsernameInput } = usePopup();
  const { logout, getAccessToken } = usePrivy();
  const { setCachedUsername } = useViewerSession();

  async function handleSubmit() {
    const trimmed = usernameInput.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const response = await fetch(`${getApiBase()}/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          username: trimmed,
        }),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { message?: string } | null;
        alert(err?.message || `Unable to create account (${response.status})`);
        return;
      }
      const data: UserResponse = await response.json();
      setCachedUsername(data.username || trimmed);
      setPopupOpen(false);
    } catch (error) {
      console.error("Fetch error:", error);
    } finally {
      setSubmitting(false);
    }
  }

  const handleCancel = async () => {
    await logout();
    setPopupOpen(false);
    navigate("/crypto");
  };

  return (
    <div>
      {isPopupOpen && (
        <div className="popup-overlay">
          <div className="popup-card">
            <div
              style={{
                fontFamily: "Verdana, Geneva, sans-serif",
                color: "#828282",
                alignSelf: "center",
                paddingTop: "40px",
                fontSize: "18px",
                textAlign: "center",
                lineHeight: "normal",
              }}
            >
              Enter Username to Create Account
            </div>
            <input
              type="text"
              style={{
                fontFamily: "Verdana, Geneva, sans-serif",
                color: "#828282",
                fontSize: "14px",
              }}
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Username"
              className="popup-input"
            />
            <div className="popup-actions">
              <div
                style={{
                  fontFamily: "Verdana, Geneva, sans-serif",
                  color: "#828282",
                  fontSize: "14px",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
                onClick={() => void handleCancel()}
              >
                cancel
              </div>
              <div
                style={{
                  fontFamily: "Verdana, Geneva, sans-serif",
                  color: "#828282",
                  fontSize: "14px",
                  cursor: submitting ? "wait" : "pointer",
                  textDecoration: "underline",
                }}
                onClick={() => void handleSubmit()}
              >
                {submitting ? "Saving..." : "Submit"}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Popup;
