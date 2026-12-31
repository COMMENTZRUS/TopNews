import React, { useCallback, useRef, useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { usePopup } from "../../assets/providers/popupContext";
import { apiFetch, extractApiError, isAbortError } from "../../lib/apiClient";
import { CATEGORY_INSTANCES, pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { timeSince } from "../../lib/safeUrl";
import { isValidEmail } from "../../lib/validation";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import { ConnectedWalletsPanel } from "./ConnectedWalletsPanel";
import { HumanityVerificationCard } from "./HumanityVerificationCard";
import { UsdcWalletsPanel } from "./UsdcWalletsPanel";
import { EarningsHistoryPanel } from "./EarningsHistoryPanel";
import { UserBadgesPanel, type UserBadgesPayload } from "./UserBadgesPanel";
import { HumanityVerifiedBadge } from "../commentProtocol/HumanityVerifiedBadge";
import {
  loadCustomIndexerOrigin,
  saveCustomIndexerOrigin,
  validateCustomIndexerOrigin,
} from "../../lib/commentProtocol/constants";

interface User {
  id?: string;
  _id?: string;
  username: string;
  email?: string;
  about?: string;
  createdAt: string;
  points?: number;
  og69Verified?: boolean;
  humanityVerified?: boolean;
  humanityVerifiedAt?: string;
  dmMode?: string;
  dmMinReputationUsdc?: number;
  dmPriceUsdc?: number;
  emailNotifications?: boolean;
  submissions: string[];
  comments: string[];
  protocolCommentsCount?: number;
  totalComments?: number;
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

const PRODUCTION_CSP_INDEXER_ORIGINS = new Set([
  "https://commentprotocol.com",
  "https://www.commentprotocol.com",
  "https://api.market.commentprotocol.com",
]);

function isCspAllowlistedIndexerOrigin(origin: string): boolean {
  const clean = origin.trim().toLowerCase().replace(/\/+$/, "");
  if (PRODUCTION_CSP_INDEXER_ORIGINS.has(clean)) return true;
  if (typeof window !== "undefined" && window.location?.origin?.toLowerCase() === clean) {
    return true;
  }
  if (import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) {
    return true;
  }
  return false;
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
  const [badgeCounts, setBadgeCounts] = useState<{ unlocked: number; total: number } | null>(null);
  const [badgesTotalComments, setBadgesTotalComments] = useState<number>(0);
  const streakLoadedRef = useRef(false);
  const handleStreakLoaded = useCallback((days: number) => {
    streakLoadedRef.current = true;
    setStreakDays(days);
  }, []);
  const handleBadgesLoaded = useCallback((p: UserBadgesPayload) => {
    setBadgeCounts({ unlocked: p.unlockedCount, total: p.totalCount });
    if (typeof p.streakDays === "number") {
      streakLoadedRef.current = true;
      if (p.streakDays > 0) {
        setStreakDays(p.streakDays);
      }
    }
    if (typeof p.totalComments === "number" && Number.isFinite(p.totalComments) && p.totalComments > 0) {
      setBadgesTotalComments((prev) => Math.max(prev, p.totalComments));
    }
  }, []);

  const handleNavigateOverviewSection = useCallback(
    (sectionId: "usdc-wallets" | "connected-wallets" | "account-bio-section") => {
      navigate(`/profile#${sectionId}`);
    },
    [navigate],
  );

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
  const hasLoadedProfileRef = useRef(false);
  const indexerProbeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      indexerProbeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (activeTab !== "overview" || !location.hash || loadingProfile || !user) return;
    const targetId = location.hash.replace(/^#/, "");
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeTab, location.hash, loadingProfile, user]);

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
  const [savingAbout, setSavingAbout] = useState(false);
  const [aboutSavedMsg, setAboutSavedMsg] = useState<string | null>(null);
  const [aboutError, setAboutError] = useState<string | null>(null);
  const [savingEmail, setSavingEmail] = useState(false);
  const [dmMode, setDmMode] = useState<"open" | "reputation" | "paid">("open");
  const [dmMinRep, setDmMinRep] = useState("10");
  const [dmPrice, setDmPrice] = useState("5");
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [savingDm, setSavingDm] = useState(false);
  const [dmSavedMsg, setDmSavedMsg] = useState<string | null>(null);
  const [dmError, setDmError] = useState<string | null>(null);

  // Post a Job (collapsible so dashboard stays clean & uncluttered)
  const [showJobForm, setShowJobForm] = useState(false);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);
  const [jobDetails, setJobDetails] = useState({
    title: "",
    url: "",
    body: "",
    category: "",
  });

  // Optional custom self-hosted community indexer override (read-only thread/proof endpoints)
  const [showIndexerSettings, setShowIndexerSettings] = useState(false);
  const [customIndexerInput, setCustomIndexerInput] = useState<string>(
    () => loadCustomIndexerOrigin() || "",
  );
  const [activeCustomIndexer, setActiveCustomIndexer] = useState<string | null>(() =>
    loadCustomIndexerOrigin(),
  );
  const [indexerMsg, setIndexerMsg] = useState<string | null>(null);
  const [indexerError, setIndexerError] = useState<string | null>(null);
  const [probingIndexer, setProbingIndexer] = useState(false);

  const probeCustomIndexerHealth = async (
    origin: string,
    signal: AbortSignal,
  ): Promise<{ ok: true; endpoint: string } | { ok: false; reason: string }> => {
    const endpoints = ["/health", "/api/v1/health"];
    let lastStatus: number | null = null;
    let hadNetworkOrCorsError = false;
    let timedOut = false;

    for (const path of endpoints) {
      if (signal.aborted) {
        return { ok: false, reason: "Probe cancelled." };
      }
      const perCallController = new AbortController();
      const onParentAbort = () => perCallController.abort();
      signal.addEventListener("abort", onParentAbort, { once: true });
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        perCallController.abort();
      }, 4500);
      try {
        const res = await fetch(`${origin}${path}`, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          signal: perCallController.signal,
        });
        if (res.ok) {
          return { ok: true, endpoint: path };
        }
        lastStatus = res.status;
      } catch (err) {
        if (signal.aborted) {
          return { ok: false, reason: "Probe cancelled." };
        }
        if (isAbortError(err)) {
          timedOut = true;
        } else {
          hadNetworkOrCorsError = true;
        }
      } finally {
        window.clearTimeout(timeoutId);
        signal.removeEventListener("abort", onParentAbort);
      }
    }

    if (lastStatus !== null && !hadNetworkOrCorsError) {
      return {
        ok: false,
        reason: `Indexer at ${origin} responded with HTTP ${lastStatus} on /health and /api/v1/health. Custom indexer was not saved.`,
      };
    }
    if (timedOut && !hadNetworkOrCorsError) {
      return {
        ok: false,
        reason: `Timed out reaching ${origin}/health. Verify the indexer node is online and reachable, then try again. Custom indexer was not saved.`,
      };
    }
    const pageOrigin = typeof window !== "undefined" ? window.location.origin : "this origin";
    if (!isCspAllowlistedIndexerOrigin(origin)) {
      return {
        ok: false,
        reason: `Blocked by browser Content Security Policy (CSP), CORS, or network error reaching ${origin}. Enforced production CSP restricts connect-src to allowlisted indexer origins (such as https://www.commentprotocol.com), so arbitrary remote https:// nodes will fail in production unless their origin is added to TopNews's CSP allowlist and sends Access-Control-Allow-Origin for ${pageOrigin}. Custom indexer was not saved.`,
      };
    }
    return {
      ok: false,
      reason: `Could not reach ${origin}/health or /api/v1/health (network, CORS, or CSP blocked). Ensure the indexer is online and sends Access-Control-Allow-Origin for ${pageOrigin}. Custom indexer was not saved.`,
    };
  };

  const handleSaveCustomIndexer = async () => {
    if (probingIndexer) return;
    setIndexerMsg(null);
    setIndexerError(null);
    const trimmed = customIndexerInput.trim();
    if (!trimmed) {
      saveCustomIndexerOrigin(null);
      setActiveCustomIndexer(null);
      setCustomIndexerInput("");
      setIndexerMsg("Reset to default read indexer.");
      return;
    }

    const isDevBuild = Boolean(import.meta.env.DEV);
    if (!isDevBuild && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)) {
      setIndexerError(
        "Local http://localhost:* indexers are only permitted in local development builds. Production CSP restricts browser connections to allowlisted HTTPS indexers.",
      );
      return;
    }

    const cleanOrigin = validateCustomIndexerOrigin(trimmed, { allowDevLocalhost: isDevBuild });
    if (!cleanOrigin) {
      setIndexerError(
        isDevBuild
          ? "Indexer URL must use https:// (or http://localhost for local dev nodes)."
          : "Indexer URL must use an allowlisted https:// origin (http://localhost is only supported in local dev builds).",
      );
      return;
    }

    indexerProbeAbortRef.current?.abort();
    const controller = new AbortController();
    indexerProbeAbortRef.current = controller;
    setProbingIndexer(true);
    try {
      const probe = await probeCustomIndexerHealth(cleanOrigin, controller.signal);
      if (controller.signal.aborted) return;
      if (!probe.ok) {
        setIndexerError(probe.reason);
        return;
      }
      const saved = saveCustomIndexerOrigin(cleanOrigin);
      setActiveCustomIndexer(saved);
      setCustomIndexerInput(saved || "");
      setIndexerMsg(
        saved
          ? `Health check passed (${probe.endpoint}). Read-only thread & proof requests will now query ${saved}. Signatures are still verified locally in your browser.`
          : "Reset to default read indexer.",
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setIndexerError(err instanceof Error ? err.message : "Invalid indexer URL");
      }
    } finally {
      if (indexerProbeAbortRef.current === controller) {
        indexerProbeAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setProbingIndexer(false);
      }
    }
  };

  const handleResetCustomIndexer = () => {
    indexerProbeAbortRef.current?.abort();
    setProbingIndexer(false);
    saveCustomIndexerOrigin(null);
    setActiveCustomIndexer(null);
    setCustomIndexerInput("");
    setIndexerError(null);
    setIndexerMsg("Reset to default read indexer.");
  };

  const loadProfile = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      if (!authenticated) {
        hasLoadedProfileRef.current = false;
        setUser(null);
        setLoadingProfile(false);
        setProfileError(null);
        return;
      }
      const isBackgroundRefresh = Boolean(options?.silent) || hasLoadedProfileRef.current;
      if (!isBackgroundRefresh) {
        setLoadingProfile(true);
        setProfileError(null);
      }
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) {
          if (!signal?.aborted && !isBackgroundRefresh) setLoadingProfile(false);
          return;
        }
        const [meRes, inboxRes, summaryRes, badgesRes] = await Promise.all([
          apiFetch("/users/me", { method: "GET", token, signal }),
          apiFetch("/messages/inbox", { token, signal }).catch(() => null),
          apiFetch("/notifications/summary", { token, signal }).catch(() => null),
          apiFetch("/users/me/badges", { token, signal }).catch(() => null),
        ]);

        if (!meRes.ok) {
          throw new Error(`Unable to load profile (${meRes.status})`);
        }
        const rawText = await meRes.text();
        const data = (rawText ? JSON.parse(rawText) : null) as User | null;
        if (!signal?.aborted) {
          hasLoadedProfileRef.current = Boolean(data);
          setUser(data);
          setProfileError(null);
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
          if (badgesRes?.ok) {
            const badgesJson = (await badgesRes.json().catch(() => null)) as
              | Partial<UserBadgesPayload>
              | null;
            if (badgesJson) {
              if (
                typeof badgesJson.unlockedCount === "number" &&
                typeof badgesJson.totalCount === "number"
              ) {
                setBadgeCounts({
                  unlocked: badgesJson.unlockedCount,
                  total: badgesJson.totalCount,
                });
              }
              if (typeof badgesJson.streakDays === "number" && badgesJson.streakDays > 0) {
                streakLoadedRef.current = true;
                setStreakDays((prev) => Math.max(prev, badgesJson.streakDays ?? 0));
              }
              if (
                typeof badgesJson.totalComments === "number" &&
                Number.isFinite(badgesJson.totalComments) &&
                badgesJson.totalComments > 0
              ) {
                setBadgesTotalComments((prev) => Math.max(prev, badgesJson.totalComments ?? 0));
              }
            }
          }
        }
      } catch (error) {
        if (isAbortError(error)) return;
        console.error("Fetch error:", error);
        if (!signal?.aborted && !isBackgroundRefresh) {
          setProfileError(
            error instanceof Error ? error.message : "Could not load your profile.",
          );
        }
      } finally {
        if (!signal?.aborted && !isBackgroundRefresh) setLoadingProfile(false);
      }
    },
    [authenticated, getAccessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile, username]);

  // Ensure <StreakBadge> in the profile header loads even on direct visits to `/profile/messages` (L-6).
  useEffect(() => {
    if (!authenticated || !user || activeTab !== "messages" || streakLoadedRef.current) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const res = await apiFetch("/pools/me/history", {
          token,
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;
        const json = (await res.json().catch(() => null)) as {
          streak?: { currentStreak?: number };
        } | null;
        if (!controller.signal.aborted && json?.streak) {
          streakLoadedRef.current = true;
          const days = Number(json.streak.currentStreak ?? 0);
          if (Number.isFinite(days) && days > 0) {
            setStreakDays(days);
          }
        }
      } catch (err) {
        if (isAbortError(err)) return;
      }
    })();
    return () => controller.abort();
  }, [authenticated, user, activeTab, getAccessToken]);

  const toggleEmailChange = () => {
    setEmailError(null);
    setChangeEmail((prev) => {
      const next = !prev;
      if (next) {
        setEmailInput(user?.email || "");
      }
      return next;
    });
  };

  const updateUserField = async (field: "about" | "email", value: string) => {
    const userId = user?.id ?? user?._id;
    if (!userId) return;
    if (field === "about" && savingAbout) return;
    if (field === "email" && savingEmail) return;

    if (field === "email") {
      const clean = value.trim().toLowerCase();
      if (!isValidEmail(clean)) {
        setEmailError("Please enter a valid email address.");
        return;
      }
      setEmailError(null);
      value = clean;
      setSavingEmail(true);
    } else {
      setAboutError(null);
      setAboutSavedMsg(null);
      setSavingAbout(true);
    }

    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const response = await apiFetch(`/users/${encodeURIComponent(userId)}`, {
        method: "PUT",
        token,
        json: { [field]: value },
      });
      if (!response.ok) {
        const msg = await extractApiError(response, `Unable to update ${field} (${response.status})`);
        if (field === "email") setEmailError(msg);
        else setAboutError(msg);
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
      else setAboutError("Network error updating about.");
    } finally {
      if (field === "email") setSavingEmail(false);
      else setSavingAbout(false);
    }
  };

  const createJob = async () => {
    if (submittingJob) return;
    setJobError(null);
    if (!jobDetails.category) {
      setJobError("Please select a job board category.");
      return;
    }
    if (!jobDetails.title.trim()) {
      setJobError("Job title is required.");
      return;
    }
    setSubmittingJob(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const response = await apiFetch("/jobs", {
        method: "POST",
        token,
        json: {
          title: jobDetails.title.trim(),
          url: jobDetails.url.trim(),
          text: jobDetails.body.trim() || undefined,
          category: jobDetails.category,
        },
      });
      if (!response.ok) {
        setJobError(await extractApiError(response, `Error posting job (${response.status})`));
        return;
      }
      navigate(`${pathPrefixForCategoryKey(jobDetails.category)}/jobs`);
    } catch (error) {
      console.error("Job posting error:", error);
      setJobError("Network error posting job. Please try again.");
    } finally {
      setSubmittingJob(false);
    }
  };

  const saveDmSettings = async () => {
    if (savingDm) return;
    setDmSavedMsg(null);
    setDmError(null);
    const parsedMinRep = Number(dmMinRep);
    const parsedPrice = Number(dmPrice);
    const safeMinRep = Number.isFinite(parsedMinRep) ? Math.max(0, parsedMinRep) : 0;
    const safePrice = Number.isFinite(parsedPrice) ? Math.max(0, parsedPrice) : 0;
    setDmMinRep(String(safeMinRep));
    setDmPrice(String(safePrice));
    setSavingDm(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await apiFetch("/messages/settings", {
        method: "PUT",
        token,
        json: {
          dmMode,
          dmMinReputationUsdc: safeMinRep,
          dmPriceUsdc: safePrice,
          emailNotifications,
        },
      });
      if (!res.ok) {
        setDmError(await extractApiError(res, `Failed to save DM settings (${res.status})`));
        return;
      }
      setUser((prev) =>
        prev
          ? {
              ...prev,
              dmMode,
              dmMinReputationUsdc: safeMinRep,
              dmPriceUsdc: safePrice,
              emailNotifications,
            }
          : prev,
      );
      setDmSavedMsg("Saved");
      setTimeout(() => setDmSavedMsg(null), 2000);
    } catch {
      setDmError("Network error saving DM settings.");
    } finally {
      setSavingDm(false);
    }
  };

  const handleQuickDm = (e: React.FormEvent) => {
    e.preventDefault();
    const target = quickDmUser.trim();
    if (!target) return;
    setQuickDmUser("");
    navigate(`/messages/${encodeURIComponent(target)}`);
  };

  if (!ready) {
    return (
      <div style={{ padding: "8px 0", fontSize: "12px", color: "#828282" }}>
        Loading profile...
      </div>
    );
  }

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

  if (loadingProfile && !user) {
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
    <div
      data-clarity-mask="true"
      data-ftdp-ignore="true"
      style={{ fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}
    >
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
            <HumanityVerifiedBadge verified={user.humanityVerified} />
            <StreakBadge days={streakDays} showSingleDay />
          </div>
          <div style={{ fontSize: "11px", color: "#666", marginTop: "4px" }}>
            Joined {new Date(user.createdAt).toLocaleDateString()} ·{" "}
            {user.points ?? 0} karma · {user.submissions?.length ?? 0} submissions ·{" "}
            {Math.max(
              user.comments?.length ?? 0,
              Number(user.totalComments ?? 0) || 0,
              (user.comments?.length ?? 0) + (Number(user.protocolCommentsCount ?? 0) || 0),
              badgesTotalComments,
            )}{" "}
            comments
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
      <nav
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
                badgeCounts !== null
                  ? `🏅 Badges (${badgeCounts.unlocked}/${badgeCounts.total})`
                  : "🏅 Badges",
            },
            {
              key: "messages",
              to: "/profile/messages",
              label: "⚙️ DM Settings",
            },
            {
              key: "inbox",
              to: "/messages",
              label: unreadDms > 0 ? `✉️ Inbox (${unreadDms})` : "✉️ Inbox",
            },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Link
              key={tab.key}
              to={tab.to}
              aria-current={isActive ? "page" : undefined}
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
      </nav>

      {/* Subpage: Badges (/profile/badges) */}
      {activeTab === "badges" && (
        <UserBadgesPanel
          mode="self"
          onBadgesLoaded={handleBadgesLoaded}
          onNavigateSection={handleNavigateOverviewSection}
        />
      )}

      {/* Subpage: Overview (/profile) */}
      {activeTab === "overview" && (
        <>
          {/* 1b. Humanity Protocol Hand Scan Verification (required after 100 comments for Prize Pool payouts) */}
          <HumanityVerificationCard />

          {/* 2. Connected Wallets (OpenSea-style multi-wallet Ethereum + Solana) */}
          <ConnectedWalletsPanel
            og69Verified={user.og69Verified}
            onOg69Updated={() => void loadProfile(undefined, { silent: true })}
          />

          {/* 3. Three USDC Wallets & Karma */}
          <UsdcWalletsPanel karma={user.points ?? 0} og69Verified={Boolean(user.og69Verified)} />

          {/* 3b. Daily Prize Pool Earnings History & Commenting Streak */}
          <EarningsHistoryPanel onStreakLoaded={handleStreakLoaded} />
        </>
      )}

      {/* Subpage: DM Settings (/profile/messages) */}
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
            DM Settings
          </strong>
          <Link to="/messages" style={{ fontSize: "11px", color: "#053eff", textDecoration: "underline" }}>
            Open Inbox{unreadDms > 0 ? ` (${unreadDms} unread)` : ""} →
          </Link>
        </div>

        <form
          onSubmit={handleQuickDm}
          data-ftdp-ignore="true"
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
            <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={savingDm}
                onClick={() => void saveDmSettings()}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: savingDm ? "wait" : "pointer" }}
              >
                {savingDm ? "Saving..." : "Save DM & Notification Settings"}
              </button>
              {dmError ? <span style={{ color: "#c00", fontSize: "11px" }}>{dmError}</span> : null}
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
          <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={savingAbout}
              onClick={() => void updateUserField("about", aboutInput)}
              style={{ fontSize: "11px", padding: "4px 10px", cursor: savingAbout ? "wait" : "pointer" }}
            >
              {savingAbout ? "Saving..." : user.about ? "Update About" : "Save About"}
            </button>
            {aboutError ? <span style={{ color: "#c00", fontSize: "11px" }}>{aboutError}</span> : null}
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
                disabled={savingEmail}
                onClick={() => void updateUserField("email", emailInput)}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: savingEmail ? "wait" : "pointer" }}
              >
                {savingEmail ? "Saving..." : "Save Email"}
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
                {CATEGORY_INSTANCES.filter(
                  (inst) => inst.categoryKey !== "a-rich-mans-news" || Boolean(user.og69Verified),
                ).map((inst) => (
                  <option key={inst.categoryKey} value={inst.categoryKey}>
                    {inst.hub === "main" ? inst.title : `${inst.title} (${inst.hub})`}
                  </option>
                ))}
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
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={submittingJob}
                onClick={() => void createJob()}
                style={{ fontSize: "11px", padding: "5px 12px", cursor: submittingJob ? "wait" : "pointer" }}
              >
                {submittingJob ? "Submitting..." : "Submit Job Post"}
              </button>
              {jobError ? <span style={{ color: "#c00", fontSize: "11px" }}>{jobError}</span> : null}
            </div>
          </div>
        )}
      </div>

      {/* 6. Advanced: Custom Community Indexer Override (collapsible, zero visual clutter) */}
      <div style={sectionCardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div>
            <strong style={{ fontSize: "13px" }}>Community Indexer Node</strong>
            <span style={{ marginLeft: "8px", fontSize: "11px", color: "#666" }}>
              {activeCustomIndexer ? `Custom: ${activeCustomIndexer}` : "Default"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowIndexerSettings((v) => !v)}
            style={{ fontSize: "11px", padding: "3px 10px", cursor: "pointer" }}
          >
            {showIndexerSettings ? "Hide" : "Configure"}
          </button>
        </div>

        {showIndexerSettings && (
          <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "8px", maxWidth: "560px" }}>
            <div style={{ fontSize: "11px", color: "#555", lineHeight: 1.5 }}>
              Optional read-only override for thread and cryptographic proof lookups. Enforced
              production Content Security Policy (CSP) restricts browser connections to allowlisted
              indexers (such as <code>https://www.commentprotocol.com</code>); local{" "}
              <code>http://localhost:*</code> nodes are supported only in local development builds.
              Arbitrary unallowlisted remote <code>https://</code> origins will be blocked by CSP
              in production. Every comment signature and Merkle proof is still verified locally in
              your browser.
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <input
                type="url"
                value={customIndexerInput}
                onChange={(e) => setCustomIndexerInput(e.target.value)}
                placeholder={
                  import.meta.env.DEV
                    ? "https://www.commentprotocol.com or http://localhost:8787"
                    : "https://www.commentprotocol.com (allowlisted HTTPS indexer)"
                }
                style={{ flex: 1, minWidth: "240px", padding: "4px 6px", fontSize: "12px" }}
              />
              <button
                type="button"
                disabled={probingIndexer}
                onClick={() => void handleSaveCustomIndexer()}
                style={{ fontSize: "11px", padding: "4px 10px", cursor: probingIndexer ? "wait" : "pointer" }}
              >
                {probingIndexer ? "Checking..." : "Save"}
              </button>
              {activeCustomIndexer && (
                <button
                  type="button"
                  onClick={handleResetCustomIndexer}
                  style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
                >
                  Reset Default
                </button>
              )}
            </div>
            {indexerMsg ? <div style={{ color: "#15803d", fontSize: "11px" }}>{indexerMsg}</div> : null}
            {indexerError ? <div style={{ color: "#c00", fontSize: "11px" }}>{indexerError}</div> : null}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
};

export default IndexCurrentUser;
