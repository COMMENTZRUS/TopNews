import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { UsdcWalletsPanel } from "./UsdcWalletsPanel";

interface User {
  id?: string;
  _id?: string;
  username: string;
  email?: string;
  about?: string;
  createdAt: string;
  og69Verified?: boolean;
  dmMode?: string;
  dmMinReputationUsdc?: number;
  dmPriceUsdc?: number;
  emailNotifications?: boolean;
  submissions: string[];
  comments: string[];
  upvotedSubmissions: string[];
  jobs: string[];
}

const IndexCurrentUser: React.FC = () => {
  const navigate = useNavigate();
  const { authenticated, login, getAccessToken } = usePrivy();
  const [user, setUser] = useState<User | null>(null);
  const [changeEmail, setChangeEmail] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [aboutInput, setAboutInput] = useState("");
  const [dmMode, setDmMode] = useState<"open" | "reputation" | "paid">("open");
  const [dmMinRep, setDmMinRep] = useState("10");
  const [dmPrice, setDmPrice] = useState("5");
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [dmSavedMsg, setDmSavedMsg] = useState<string | null>(null);
  const [jobDetails, setJobDetails] = useState({
    title: "",
    url: "",
    body: "",
    category: "",
  });

  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const response = await fetch(`${getApiBase()}/users/me`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Error: ${response.status}`);
        const data = (await response.json()) as User;
        if (!controller.signal.aborted) {
          setUser(data);
          if (data.dmMode === "reputation" || data.dmMode === "paid" || data.dmMode === "open") {
            setDmMode(data.dmMode);
          }
          if (typeof data.dmMinReputationUsdc === "number") {
            setDmMinRep(String(data.dmMinReputationUsdc));
          }
          if (typeof data.dmPriceUsdc === "number") {
            setDmPrice(String(data.dmPriceUsdc));
          }
          if (typeof data.emailNotifications === "boolean") {
            setEmailNotifications(data.emailNotifications);
          }
        }
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        console.error("Fetch error:", error);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  const toggleEmailChange = () => {
    setEmailError(null);
    setChangeEmail((prev) => !prev);
  };

  const updateUserField = async (field: string, value: string) => {
    const userId = user?.id ?? user?._id;
    if (!userId) return;
    if (field === "email") {
      const clean = value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        setEmailError("Please enter a valid email address.");
        return;
      }
      setEmailError(null);
      value = clean;
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await fetch(`${getApiBase()}/users/${encodeURIComponent(userId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ [field]: value }),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
        const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
        if (field === "email") {
          setEmailError(msg || `Unable to update email (${response.status})`);
        }
        return;
      }
      const updatedUser = (await response.json()) as User;
      setUser((prev) => (prev ? { ...prev, ...updatedUser } : updatedUser));
      if (field === "email") toggleEmailChange();
    } catch (error) {
      console.error("Update error:", error);
      if (field === "email") setEmailError("Network error updating email.");
    }
  };

  const createJob = async () => {
    if (!jobDetails.category) return;
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await fetch(`${getApiBase()}/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: jobDetails.title,
          url: jobDetails.url,
          text: jobDetails.body || undefined,
          category: jobDetails.category,
        }),
      });
      if (!response.ok) throw new Error("Error posting job");
      navigate(`${pathPrefixForCategoryKey(jobDetails.category)}/jobs`);
    } catch (error) {
      console.error("Job posting error:", error);
    }
  };

  const saveDmSettings = async () => {
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    setDmSavedMsg(null);
    const res = await fetch(`${getApiBase()}/messages/settings`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        dmMode,
        dmMinReputationUsdc: Number(dmMinRep) || 0,
        dmPriceUsdc: Number(dmPrice) || 0,
        emailNotifications,
      }),
    });
    if (res.ok) {
      setDmSavedMsg("Saved");
      setTimeout(() => setDmSavedMsg(null), 2000);
    }
  };

  if (!user) return <div>Loading...</div>;

  return (
    <div>
      <div>
        <p>User: {user.username}</p>
        <p>Created: {new Date(user.createdAt).toLocaleDateString()}</p>
      </div>
      <UsdcWalletsPanel />
      <div
        style={{
          margin: "12px 0 16px",
          padding: "12px",
          backgroundColor: "#fff",
          border: "1px solid #d9d9d9",
          borderRadius: "6px",
          fontSize: "12px",
          fontFamily: "Verdana, Geneva, sans-serif",
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: "8px" }}>
          DM Inbox &amp; Email Alerts
          {dmSavedMsg ? (
            <span style={{ marginLeft: "8px", color: "#0d7a4f", fontWeight: 400, fontSize: "11px" }}>
              ({dmSavedMsg})
            </span>
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "11px" }}>
          <label style={{ cursor: "pointer" }}>
            <input
              type="radio"
              name="dmMode"
              checked={dmMode === "open"}
              onChange={() => setDmMode("open")}
            />{" "}
            Open inbox (anyone can DM me for free)
          </label>
          <label style={{ cursor: "pointer" }}>
            <input
              type="radio"
              name="dmMode"
              checked={dmMode === "reputation"}
              onChange={() => setDmMode("reputation")}
            />{" "}
            Reputation-gated: require at least ${" "}
            <input
              type="number"
              min="0"
              step="1"
              value={dmMinRep}
              onChange={(e) => setDmMinRep(e.target.value)}
              style={{ width: "64px", fontSize: "11px" }}
            />{" "}
            USDC in sender&apos;s Reputation Wallet
          </label>
          <label style={{ cursor: "pointer" }}>
            <input
              type="radio"
              name="dmMode"
              checked={dmMode === "paid"}
              onChange={() => setDmMode("paid")}
            />{" "}
            Paid DM: charge ${" "}
            <input
              type="number"
              min="0"
              step="0.5"
              value={dmPrice}
              onChange={(e) => setDmPrice(e.target.value)}
              style={{ width: "64px", fontSize: "11px" }}
            />{" "}
            USDC from sender&apos;s Tip Jar (sent to your chosen tip wallet)
          </label>
          <label style={{ cursor: "pointer", marginTop: "6px" }}>
            <input
              type="checkbox"
              checked={emailNotifications}
              onChange={(e) => setEmailNotifications(e.target.checked)}
            />{" "}
            Email me for new DMs, USDC tips, and bounty awards
          </label>
          <div style={{ marginTop: "6px" }}>
            <button
              type="button"
              onClick={() => void saveDmSettings()}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
            >
              Save DM &amp; Alert Settings
            </button>
          </div>
        </div>
      </div>
      <div>
        <p>About:</p>
        <p>{user.about ? user.about : ""}</p>
        <textarea
          value={aboutInput}
          onChange={(e) => setAboutInput(e.target.value)}
          rows={5}
          cols={60}
        />
        <br />
        <br />
        <button onClick={() => void updateUserField("about", aboutInput)}>
          {user.about ? "Update About" : "Add About"}
        </button>
      </div>
      <br />
      <div>
        <p>Email:</p>
        {changeEmail ? (
          <div>
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={user.email || "Enter your email"}
            />
            <button onClick={() => void updateUserField("email", emailInput)}>
              Save Email
            </button>
            {emailError && (
              <div style={{ color: "#c00", fontSize: "11px", marginTop: "4px" }}>
                {emailError}
              </div>
            )}
          </div>
        ) : (
          <p>{user.email || "No email provided"}</p>
        )}
        <button onClick={toggleEmailChange}>
          {changeEmail ? "Cancel" : "Change Email"}
        </button>
      </div>
      <br />
      <div style={{ marginBottom: "10px" }}>
        <p>Post a Job:</p>
        <div>
          <div>
            <label>Category:</label>
          </div>
          <br />
          <select
            value={jobDetails.category || ""}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, category: e.target.value }))
            }
          >
            <option value="">Select a job category</option>
            <option value="Crypto">Crypto</option>
            <option value="AI">AI</option>
            <option value="Memecoins">Memecoins</option>
            <option value="DePIN">Podcasts</option>
            <option value="NFT">NFT</option>
            <option value="DeSci">DeSci</option>
            <option value="Film">Film</option>
            <option value="Gaming">Gaming</option>
            <option value="awesome-news">Awesome News</option>
            <option value="a-rich-mans-news">A Rich Mans News</option>
            <option value="brutal-news">Brutal News</option>
          </select>
        </div>
        <br />
        <div>
          <div>
            <label>Title:</label>
          </div>
          <br />
          <input
            type="text"
            value={jobDetails.title}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, title: e.target.value }))
            }
          />
        </div>
        <div>
          <div style={{ marginTop: "10px" }}>
            <label>URL:</label>
          </div>
          <br />
          <input
            type="text"
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            value={jobDetails.url}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, url: e.target.value }))
            }
          />
        </div>
        <div>
          <div style={{ marginTop: "10px" }}>
            <label>Body:</label>
          </div>
          <br />
          <textarea
            value={jobDetails.body}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, body: e.target.value }))
            }
          />
        </div>
        <br />
        <button onClick={() => void createJob()}>Submit Job Post</button>
      </div>
    </div>
  );
};

export default IndexCurrentUser;
