import React, { useCallback, useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { usePopup } from "../../assets/providers/popupContext";
import { getApiBase } from "../../lib/apiBase";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { timeSince } from "../../lib/safeUrl";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import { ConnectedWalletsPanel } from "./ConnectedWalletsPanel";
import { UsdcWalletsPanel } from "./UsdcWalletsPanel";
import { EarningsHistoryPanel } from "./EarningsHistoryPanel";
import { UserBadgesPanel } from "./UserBadgesPanel";

interface User {
  id?: string;
  _id?: string;
  username: string;
  email?: string;
  about?: string;
  createdAt: string;
  points?: number;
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

interface InboxThreadPreview {
  peerUsername: string;
  peerOg69Verified: boolean;
  lastMessage: string;
  lastMessageAt: string;
  lastFromMe: boolean;
  unreadCount: number;
}

const sectionCardStyle: React.CSSProperties = {
  margin: "14px 0",
  padding: "14px",
  backgroundColor: "#ffffff",
  border: "1px solid #d5dede",
  borderRadius: "6px",
  fontFamily: "Verdana, Geneva, sans-serif",
  fontSize: "12px",
  boxSizing: "border-box",
};

const IndexCurrentUser: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { ready, authenticated, login, logout, linkWallet, getAccessToken } = usePrivy();
  const { username, usernameMissing, emailMissing } = useViewerSession();
  const { setPopupOpen } = usePopup();
  const [loggingOut, setLoggingOut] = useState(false);

  const normalizedPath = location.pathname.replace(/\/+$/, "") || "/profile";
  const activeTab: "overview" | "badges" | "messages" =
    normalizedPath === "/profile/badges"
      ? "badges"
      : normalizedPath === "/profile/messages"
        ? "messages"
        : "overview";
  const [unlockedBadgeCount, setUnlockedBadgeCount] = useState<number | null>(null);

  const handleNavigateOverviewSection = useCallback(
    (sectionId: "usdc-wallets" | "connected-wallets" | "account-bio-section") => {
      navigate(`/profile#${sectionId}`);
    },
    [navigate],
  );

  useEffect(() => {
    if (activeTab !== "overview" || !location.hash) return;
    const targetId = location.hash.replace(/^#/, "");
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activeTab, location.hash]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      navigate("/");
    } catch (error) {
      console.error("Error during logout:", error);
    } finally {
      setLoggingOut(false);
    }
  };

  const [user, setUser] = useState<User | null>(null);
  const [streakDays, setStreakDays] = useState(0);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Live inbox + alerts preview right on the dashboard
  const [recentThreads, setRecentThreads] = useState<InboxThreadPreview[]>([]);
  const [unreadDms, setUnreadDms] = useState(0);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [quickDmUser, setQuickDmUser] = useState("");

  // Account & DM settings
  const [changeEmail, setChangeEmail] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [aboutInput, setAboutInput] = useState("");
  const [aboutSavedMsg, setAboutSavedMsg] = useState<string | null>(null);
  const [dmMode, setDmMode] = useState<"open" | "reputation" | "paid">("open");
  const [dmMinRep, setDmMinRep] = useState("10");
  const [dmPrice, setDmPrice] = useState("5");
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [dmSavedMsg, setDmSavedMsg] = useState<string | null>(null);

  // Post a Job (collapsible so dashboard stays clean & uncluttered)
  const [showJobForm, setShowJobForm] = useState(false);
  const [jobDetails, setJobDetails] = useState({
    title: "",
    url: "",
    body: "",
    category: "",
  });

  const loadProfile = useCallback(
    async (signal?: AbortSignal) => {
      if (!authenticated) {
        setUser(null);
        setLoadingProfile(false);
        setProfileError(null);
        return;
      }
      setLoadingProfile(true);
      setProfileError(null);
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) {
          if (!signal?.aborted) setLoadingProfile(false);
          return;
        }
        const [meRes, inboxRes, summaryRes] = await Promise.all([
          fetch(`${getApiBase()}/users/me`, {
            method: "GET",
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }),
          fetch(`${getApiBase()}/messages/inbox`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }).catch(() => null),
          fetch(`${getApiBase()}/notifications/summary`, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          }).catch(() => null),
        ]);

        if (!meRes.ok) {
          throw new Error(`Unable to load profile (${meRes.status})`);
        }
        const rawText = await meRes.text();
        const data = (rawText ? JSON.parse(rawText) : null) as User | null;
        if (!signal?.aborted) {
          setUser(data);
          if (data) {
            setAboutInput(data.about || "");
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
          if (inboxRes?.ok) {
            const inboxJson = (await inboxRes.json().catch(() => null)) as {
              threads?: InboxThreadPreview[];
              unreadCount?: number;
            } | null;
            if (Array.isArray(inboxJson?.threads)) {
              setRecentThreads(inboxJson.threads.slice(0, 5));
            }
            if (typeof inboxJson?.unreadCount === "number") {
              setUnreadDms(inboxJson.unreadCount);
            }
          }
          if (summaryRes?.ok) {
            const sumJson = (await summaryRes.json().catch(() => null)) as {
              unreadNotifications?: number;
              unreadMessages?: number;
            } | null;
            if (typeof sumJson?.unreadNotifications === "number") {
              setUnreadAlerts(sumJson.unreadNotifications);
            }
            if (typeof sumJson?.unreadMessages === "number") {
              setUnreadDms(sumJson.unreadMessages);
            }
          }
        }
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        console.error("Fetch error:", error);
        if (!signal?.aborted) {
          setProfileError(
            error instanceof Error ? error.message : "Could not load your profile.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoadingProfile(false);
      }
    },
    [authenticated, getAccessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile, username]);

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
        const err = (await response.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
        if (field === "email") {
          setEmailError(msg || `Unable to update email (${response.status})`);
        }
        return;
      }
      const updatedUser = (await response.json()) as User;
      setUser((prev) => (prev ? { ...prev, ...updatedUser } : updatedUser));
      if (field === "email") toggleEmailChange();
      if (field === "about") {
        setAboutSavedMsg("Saved");
        setTimeout(() => setAboutSavedMsg(null), 2000);
      }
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

  const handleQuickDm = (e: React.FormEvent) => {
    e.preventDefault();
    const target = quickDmUser.trim();
    if (!target) return;
    setQuickDmUser("");
    navigate(`/messages/${encodeURIComponent(target)}`);
  };

  if (!authenticated) {
    return (
      <div style={{ padding: "12px 0", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}>
        <p style={{ margin: "0 0 10px", color: "#333" }}>
          Sign in to access your profile dashboard, 3 USDC wallets (Comment Earnings, Reputation
          Wallet, and Tip Jar), Direct Messages, and notifications.
        </p>
        <button
          type="button"
          onClick={login}
          style={{
            backgroundColor: "#053eff",
            color: "#fff",
            border: "none",
            borderRadius: "4px",
            padding: "7px 14px",
            fontSize: "12px",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Sign In / Connect
        </button>
      </div>
    );
  }

  if (loadingProfile || (!ready && !user)) {
    return (
      <div style={{ padding: "8px 0", fontSize: "12px", color: "#828282" }}>
        Loading profile...
      </div>
    );
  }

  if (profileError) {
    return (
      <div style={{ padding: "10px 0", fontSize: "12px" }}>
        <div style={{ color: "#c00", marginBottom: "8px" }}>{profileError}</div>
        <button type="button" onClick={() => void loadProfile()} style={{ marginRight: "8px", cursor: "pointer" }}>
          Retry
        </button>
        <button
          type="button"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
          style={{ cursor: loggingOut ? "wait" : "pointer" }}
        >
          {loggingOut ? "Logging out..." : "Log Out"}
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{ padding: "10px 0", fontSize: "12px" }}>
        <p style={{ margin: "0 0 8px", color: "#444" }}>
          {usernameMissing || emailMissing
            ? "Finish setting your username and email to activate your profile and 3 USDC wallets."
            : "Your TopNews account is not set up yet."}
        </p>
        <button
          type="button"
          onClick={() => setPopupOpen(true)}
          style={{ marginRight: "8px", cursor: "pointer" }}
        >
          Complete Account Setup
        </button>
        <button type="button" onClick={() => void loadProfile()} style={{ marginRight: "8px", cursor: "pointer" }}>
          Refresh
        </button>
        <button
          type="button"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
          style={{ cursor: loggingOut ? "wait" : "pointer" }}
        >
          {loggingOut ? "Logging out..." : "Log Out"}
        </button>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}>
      {/* 1. Profile Header & Quick Navigation Bar */}
      <div
        style={{
          ...sectionCardStyle,
          marginTop: 0,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
        }}
      >
        <div>
          <div style={{ fontSize: "15px", fontWeight: 700, color: "#111" }}>
            {user.username}
            <Og69Badge verified={user.og69Verified} />
            <StreakBadge days={streakDays} showSingleDay />
          </div>
          <div style={{ fontSize: "11px", color: "#666", marginTop: "4px" }}>
            Joined {new Date(user.createdAt).toLocaleDateString()} ·{" "}
            {user.points ?? 0} karma · {user.submissions?.length ?? 0} submissions ·{" "}
            {user.comments?.length ?? 0} comments
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", fontSize: "11px" }}>
          <button
            type="button"
            onClick={() => linkWallet("ethereum-and-solana")}
            style={{
              padding: "5px 10px",
              backgroundColor: "#0d7a4f",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
              fontWeight: 700,
              fontSize: "11px",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            + Connect Wallet
          </button>
          <Link
            to="/profile/messages"
            style={{
              padding: "5px 10px",
              backgroundColor: unreadDms > 0 ? "#ff6600" : "#053eff",
              color: "#fff",
              borderRadius: "4px",
              textDecoration: "none",
              fontWeight: 700,
            }}
          >
            Direct Messages{unreadDms > 0 ? ` (${unreadDms})` : ""}
          </Link>
          <Link
            to="/notifications"
            style={{
              padding: "5px 10px",
              backgroundColor: "#f0f4f4",
              color: "#111",
              border: "1px solid #cfd8d8",
              borderRadius: "4px",
              textDecoration: "none",
              fontWeight: unreadAlerts > 0 ? 700 : 400,
            }}
          >
            Notifications{unreadAlerts > 0 ? ` (${unreadAlerts})` : ""}
          </Link>
          <Link
            to={`/user/${encodeURIComponent(user.username)}`}
            style={{
              padding: "5px 10px",
              backgroundColor: "#f0f4f4",
              color: "#111",
              border: "1px solid #cfd8d8",
              borderRadius: "4px",
              textDecoration: "none",
            }}
          >
            Public Profile
          </Link>
          <Link
            to="/leaders"
            style={{
              padding: "5px 10px",
              backgroundColor: "#f0f4f4",
              color: "#111",
              border: "1px solid #cfd8d8",
              borderRadius: "4px",
              textDecoration: "none",
            }}
          >
            Leaders
          </Link>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            style={{
              padding: "5px 10px",
              backgroundColor: "#fff",
              color: "#b00020",
              border: "1px solid #e0b4b4",
              borderRadius: "4px",
              cursor: loggingOut ? "wait" : "pointer",
              fontWeight: 700,
              fontSize: "11px",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            {loggingOut ? "Logging out..." : "Log Out"}
          </button>
        </div>
      </div>

      {/* Dashboard Subpage Navigation */}
      <div
        role="tablist"
        aria-label="Dashboard sections"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "6px",
          margin: "0 0 14px",
          padding: "6px",
          backgroundColor: "#eef3f3",
          border: "1px solid #d5dede",
          borderRadius: "6px",
        }}
      >
        {(
          [
            { key: "overview", to: "/profile", label: "🏠 Overview" },
            {
              key: "badges",
              to: "/profile/badges",
              label:
                unlockedBadgeCount !== null
                  ? `🏅 Badges (${unlockedBadgeCount}/40)`
                  : "🏅 Badges",
            },
            {
              key: "messages",
              to: "/profile/messages",
              label: unreadDms > 0 ? `✉️ Direct Messages (${unreadDms})` : "✉️ Direct Messages",
            },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Link
              key={tab.key}
              to={tab.to}
              role="tab"
              aria-selected={isActive}
              style={{
                padding: "6px 12px",
                borderRadius: "4px",
                textDecoration: "none",
                fontSize: "12px",
                fontWeight: isActive ? 700 : 500,
                backgroundColor: isActive ? "#053eff" : "#ffffff",
                color: isActive ? "#ffffff" : "#222222",
                border: isActive ? "1px solid #053eff" : "1px solid #cfd8d8",
              }}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      {/* Subpage: Badges (/profile/badges) */}
      {activeTab === "badges" && (
        <UserBadgesPanel
          mode="self"
          onBadgesLoaded={(p) => setUnlockedBadgeCount(p.unlockedCount)}
          onNavigateSection={handleNavigateOverviewSection}
        />
      )}

      {/* Subpage: Overview (/profile) */}
      {activeTab === "overview" && (
        <>
          {/* 2. Connected Wallets (OpenSea-style multi-wallet Ethereum + Solana) */}
          <div id="connected-wallets">
            <ConnectedWalletsPanel
              og69Verified={user.og69Verified}
              onOg69Updated={() => void loadProfile()}
            />
          </div>

          {/* 3. Three USDC Wallets & Karma */}
          <UsdcWalletsPanel karma={user.points ?? 0} />

          {/* 3b. Daily Prize Pool Earnings History & Commenting Streak */}
          <EarningsHistoryPanel onStreakLoaded={setStreakDays} />
        </>
      )}

      {/* Subpage: Direct Messages (/profile/messages) */}
      {activeTab === "messages" && (
      <div style={sectionCardStyle}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
            marginBottom: "10px",
          }}
        >
          <strong style={{ fontSize: "13px" }}>
            Direct Messages{unreadDms > 0 ? ` (${unreadDms} unread)` : ""}
          </strong>
          <Link to="/messages" style={{ fontSize: "11px", color: "#053eff", textDecoration: "underline" }}>
            Open full inbox →
          </Link>
        </div>

        <form
          onSubmit={handleQuickDm}
          style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}
        >
          <input
            type="text"
            value={quickDmUser}
            onChange={(e) => setQuickDmUser(e.target.value)}
            placeholder="Message a username..."
            style={{ flex: "1 1 200px", maxWidth: "280px", fontSize: "11px", padding: "5px 8px" }}
          />
          <button type="submit" style={{ fontSize: "11px", padding: "5px 12px", cursor: "pointer" }}>
            Start DM
          </button>
        </form>

        {recentThreads.length === 0 ? (
          <div style={{ fontSize: "11px", color: "#828282", marginBottom: "12px" }}>
            No direct messages yet.
          </div>
        ) : (
          <div
            style={{
              border: "1px solid #eaefef",
              borderRadius: "4px",
              marginBottom: "12px",
              overflow: "hidden",
            }}
          >
            {recentThreads.map((t) => (
              <div
                key={t.peerUsername}
                onClick={() => navigate(`/messages/${encodeURIComponent(t.peerUsername)}`)}
                style={{
                  padding: "7px 10px",
                  borderBottom: "1px solid #f0f4f4",
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  backgroundColor: t.unreadCount > 0 ? "#fff7f0" : "#fff",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span>
                    <strong>{t.peerUsername}</strong>
                    <Og69Badge verified={t.peerOg69Verified} />
                  </span>
                  <span style={{ color: "#666", fontSize: "11px", marginLeft: "8px" }}>
                    {t.lastFromMe ? "You: " : ""}
                    {t.lastMessage.length > 70 ? `${t.lastMessage.slice(0, 70)}…` : t.lastMessage}
                  </span>
                </div>
                <div style={{ fontSize: "10px", color: "#828282", whiteSpace: "nowrap" }}>
                  {t.unreadCount > 0 ? (
                    <span
                      style={{
                        backgroundColor: "#ff6600",
                        color: "#fff",
                        borderRadius: "10px",
                        padding: "1px 6px",
                        marginRight: "6px",
                        fontWeight: 700,
                      }}
                    >
                      {t.unreadCount}
                    </span>
                  ) : null}
                  {timeSince(t.lastMessageAt)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ borderTop: "1px solid #eee", paddingTop: "10px" }}>
          <div style={{ fontWeight: 700, marginBottom: "6px", fontSize: "12px" }}>
            DM Inbox Policy &amp; Email Notifications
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
            <label style={{ cursor: "pointer", marginTop: "4px" }}>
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
                Save DM &amp; Notification Settings
              </button>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 4. Account Settings & Post a Job (Overview subpage only) */}
      {activeTab === "overview" && (
      <>
      <div id="account-bio-section" style={sectionCardStyle}>
        <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "10px" }}>
          Account Details
        </div>

        <div style={{ marginBottom: "12px" }}>
          <div style={{ fontWeight: 600, fontSize: "11px", marginBottom: "4px", color: "#444" }}>
            About{" "}
            {aboutSavedMsg ? (
              <span style={{ color: "#0d7a4f", fontWeight: 400 }}>({aboutSavedMsg})</span>
            ) : null}
          </div>
          <textarea
            value={aboutInput}
            onChange={(e) => setAboutInput(e.target.value)}
            rows={4}
            placeholder="Tell TopNews about yourself..."
            style={{
              width: "100%",
              maxWidth: "560px",
              boxSizing: "border-box",
              padding: "6px",
              fontSize: "12px",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          />
          <div style={{ marginTop: "6px" }}>
            <button
              type="button"
              onClick={() => void updateUserField("about", aboutInput)}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
            >
              {user.about ? "Update About" : "Save About"}
            </button>
          </div>
        </div>

        <div style={{ borderTop: "1px solid #eee", paddingTop: "10px" }}>
          <div style={{ fontWeight: 600, fontSize: "11px", marginBottom: "4px", color: "#444" }}>
            Email (required)
          </div>
          {changeEmail ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder={user.email || "Enter your email"}
                style={{ fontSize: "12px", padding: "4px 6px", minWidth: "220px" }}
              />
              <button
                type="button"
                onClick={() => void updateUserField("email", emailInput)}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
              >
                Save Email
              </button>
              <button
                type="button"
                onClick={toggleEmailChange}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
              >
                Cancel
              </button>
              {emailError && (
                <div style={{ color: "#c00", fontSize: "11px", width: "100%" }}>{emailError}</div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span>{user.email || "No email provided"}</span>
              <button
                type="button"
                onClick={toggleEmailChange}
                style={{ fontSize: "11px", padding: "3px 8px", cursor: "pointer" }}
              >
                Change Email
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 5. Post a Job (clean collapsible section) */}
      <div style={sectionCardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: "13px" }}>Post a Job</strong>
          <button
            type="button"
            onClick={() => setShowJobForm((v) => !v)}
            style={{ fontSize: "11px", padding: "3px 10px", cursor: "pointer" }}
          >
            {showJobForm ? "Hide" : "New Job Post"}
          </button>
        </div>

        {showJobForm && (
          <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "8px", maxWidth: "560px" }}>
            <label style={{ fontSize: "11px" }}>
              Category
              <select
                value={jobDetails.category || ""}
                style={{ display: "block", width: "100%", marginTop: "3px", padding: "4px 6px", fontSize: "12px" }}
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
                {user.og69Verified ? (
                  <option value="a-rich-mans-news">A Rich Man&apos;s News</option>
                ) : null}
                <option value="brutal-news">Brutal News</option>
              </select>
            </label>
            <label style={{ fontSize: "11px" }}>
              Title
              <input
                type="text"
                value={jobDetails.title}
                style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: "3px", padding: "4px 6px", fontSize: "12px" }}
                onChange={(e) =>
                  setJobDetails((prev) => ({ ...prev, title: e.target.value }))
                }
              />
            </label>
            <label style={{ fontSize: "11px" }}>
              URL
              <input
                type="text"
                value={jobDetails.url}
                style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: "3px", padding: "4px 6px", fontSize: "12px" }}
                onChange={(e) =>
                  setJobDetails((prev) => ({ ...prev, url: e.target.value }))
                }
              />
            </label>
            <label style={{ fontSize: "11px" }}>
              Body
              <textarea
                rows={4}
                value={jobDetails.body}
                style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: "3px", padding: "4px 6px", fontSize: "12px" }}
                onChange={(e) =>
                  setJobDetails((prev) => ({ ...prev, body: e.target.value }))
                }
              />
            </label>
            <div>
              <button
                type="button"
                onClick={() => void createJob()}
                style={{ fontSize: "11px", padding: "5px 12px", cursor: "pointer" }}
              >
                Submit Job Post
              </button>
            </div>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
};

export default IndexCurrentUser;
