import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Popup.css";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import { usePopup } from "../assets/providers/popupContext";
import { getApiBase } from "../lib/apiBase";

interface UserResponse {
  id: string;
  username: string;
  email?: string;
  privyId: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extractPrivyEmail(
  user: {
    email?: { address?: string };
    linkedAccounts?: Array<{ type?: string; address?: string }>;
  } | null,
): string {
  const direct = user?.email?.address?.trim();
  if (direct) return direct;
  const linked = user?.linkedAccounts?.find(
    (acc) => acc?.type === "email" && typeof acc.address === "string" && acc.address.trim(),
  );
  return linked?.address?.trim() ?? "";
}

const Popup: React.FC = () => {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { isPopupOpen, setPopupOpen, usernameInput, setUsernameInput } = usePopup();
  const { user, logout, getAccessToken } = usePrivy();
  const { username, userId, emailMissing, setCachedUsername, setEmailCompleted } =
    useViewerSession();

  const verifiedPrivyEmail = extractPrivyEmail(user);
  const [emailInput, setEmailInput] = useState<string>(verifiedPrivyEmail);

  const isEmailOnlyMode = Boolean(emailMissing && username && userId);

  useEffect(() => {
    if (verifiedPrivyEmail) {
      setEmailInput(verifiedPrivyEmail);
    }
  }, [verifiedPrivyEmail]);

  async function handleSubmit() {
    if (submitting) return;
    setErrorMessage(null);

    const cleanEmail = (verifiedPrivyEmail || emailInput).trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    if (isEmailOnlyMode && userId) {
      setSubmitting(true);
      try {
        const token = await getAccessToken();
        const response = await fetch(`${getApiBase()}/users/${encodeURIComponent(userId)}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ email: cleanEmail }),
        });
        if (!response.ok) {
          const err = (await response.json().catch(() => null)) as {
            message?: string | string[];
          } | null;
          const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
          setErrorMessage(msg || `Unable to save email (${response.status})`);
          return;
        }
        setEmailCompleted();
        setPopupOpen(false);
      } catch (error) {
        console.error("Fetch error:", error);
        setErrorMessage("Network error saving email. Please try again.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedUsername = usernameInput.trim();
    if (trimmedUsername.length < 2 || trimmedUsername.length > 40) {
      setErrorMessage("Username must be 2–40 characters.");
      return;
    }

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
          username: trimmedUsername,
          email: cleanEmail,
        }),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
        setErrorMessage(msg || `Unable to create account (${response.status})`);
        return;
      }
      const data: UserResponse = await response.json();
      setCachedUsername(data.username || trimmedUsername);
      setEmailCompleted();
      setPopupOpen(false);
    } catch (error) {
      console.error("Fetch error:", error);
      setErrorMessage("Network error creating account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const handleCancel = async () => {
    setErrorMessage(null);
    await logout();
    setPopupOpen(false);
    navigate("/crypto");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSubmit();
    }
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
                paddingTop: "16px",
                fontSize: "17px",
                textAlign: "center",
                lineHeight: "normal",
              }}
            >
              {isEmailOnlyMode
                ? "Email Required to Continue"
                : "Create Account (Email Required)"}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {!isEmailOnlyMode && (
                <input
                  type="text"
                  style={{
                    fontFamily: "Verdana, Geneva, sans-serif",
                    color: "#333",
                    fontSize: "14px",
                  }}
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Username"
                  autoComplete="username"
                  className="popup-input"
                />
              )}
              <input
                type="email"
                style={{
                  fontFamily: "Verdana, Geneva, sans-serif",
                  color: verifiedPrivyEmail ? "#666" : "#333",
                  backgroundColor: verifiedPrivyEmail ? "#f5f5f5" : "#fff",
                  fontSize: "14px",
                }}
                value={verifiedPrivyEmail || emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                onKeyDown={handleKeyDown}
                readOnly={Boolean(verifiedPrivyEmail)}
                placeholder="Email (required)"
                autoComplete="email"
                required
                className="popup-input"
              />
              {errorMessage && (
                <div
                  style={{
                    fontFamily: "Verdana, Geneva, sans-serif",
                    color: "#c00",
                    fontSize: "12px",
                    textAlign: "center",
                    padding: "0 8px",
                  }}
                >
                  {errorMessage}
                </div>
              )}
            </div>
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
