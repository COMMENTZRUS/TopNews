import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { apiFetch, isAbortError } from "../../lib/apiClient";
import {
  emitHumanityStatusUpdate,
  startHumanityHandScan,
  verifyGitcoinPassport,
} from "../../lib/humanity";
import { collectLinkedWallets } from "../../lib/walletNormalize";

export type BadgeCategory =
  | "identity"
  | "comments"
  | "reputation"
  | "economy"
  | "community";

export type BadgeRarity = "common" | "uncommon" | "rare" | "epic" | "legendary";

export type BadgeActionType =
  | "connect_x"
  | "connect_wallet"
  | "verify_humanity"
  | "verify_gitcoin"
  | "fund_usdc"
  | "verify_og69"
  | "edit_bio";

export interface BadgeProgress {
  current: number;
  target: number;
  unit: string;
}

export interface EvaluatedUserBadge {
  id: string;
  emoji: string;
  name: string;
  description: string;
  category: BadgeCategory;
  rarity: BadgeRarity;
  unlocked: boolean;
  progress?: BadgeProgress;
  action?: BadgeActionType;
}

export interface UserBadgesPayload {
  username: string;
  unlockedCount: number;
  totalCount: number;
  twitterConnected: boolean;
  twitterUsername: string | null;
  walletConnected: boolean;
  humanityVerified: boolean;
  humanityVerifiedAt?: string | null;
  humanityConfigured?: boolean;
  gitcoinVerified?: boolean;
  gitcoinVerifiedAt?: string | null;
  gitcoinScore?: number | null;
  gitcoinConfigured?: boolean;
  streakDays: number;
  totalComments: number;
  karma: number;
  reputationUsdc: number;
  badges: EvaluatedUserBadge[];
}

type FilterKey = "all" | "earned" | BadgeCategory;

const CATEGORY_TABS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "earned", label: "Earned" },
  { key: "identity", label: "Identity" },
  { key: "comments", label: "Comments" },
  { key: "reputation", label: "Karma & Rep" },
  { key: "economy", label: "Tips & Pools" },
  { key: "community", label: "Community" },
];

const RARITY_STYLES: Record<
  BadgeRarity,
  { border: string; bg: string; tagBg: string; tagColor: string; label: string }
> = {
  common: {
    border: "#c8d6d6",
    bg: "#f9fbfb",
    tagBg: "#e8efef",
    tagColor: "#465555",
    label: "Common",
  },
  uncommon: {
    border: "#8ad1b3",
    bg: "#f2fbf7",
    tagBg: "#daf4e8",
    tagColor: "#0e6b45",
    label: "Uncommon",
  },
  rare: {
    border: "#8bb3ff",
    bg: "#f3f7ff",
    tagBg: "#dde9ff",
    tagColor: "#0a3fa8",
    label: "Rare",
  },
  epic: {
    border: "#bfa0ff",
    bg: "#f8f4ff",
    tagBg: "#ece0ff",
    tagColor: "#5a24b5",
    label: "Epic",
  },
  legendary: {
    border: "#f0b949",
    bg: "#fffaf0",
    tagBg: "#fef0c7",
    tagColor: "#8f5500",
    label: "Legendary",
  },
};

function formatProgressValue(val: number, unit: string): string {
  if (unit === "USDC") {
    return `$${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }
  return val.toLocaleString();
}

type Props = {
  /** "self" loads authenticated /users/me/badges with action buttons; "public" loads /users/badges/:username. */
  mode: "self" | "public";
  username?: string;
  onBadgesLoaded?: (payload: UserBadgesPayload) => void;
  onNavigateSection?: (
    sectionId: "usdc-wallets" | "connected-wallets" | "account-bio-section",
  ) => void;
};

export const UserBadgesPanel: React.FC<Props> = ({
  mode,
  username,
  onBadgesLoaded,
  onNavigateSection,
}) => {
  const { authenticated, user: privyUser, linkWallet, linkTwitter, getAccessToken } = usePrivy();
  const { wallets } = useWallets();

  const [payload, setPayload] = useState<UserBadgesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>(mode === "public" ? "earned" : "all");
  const [expandedPublic, setExpandedPublic] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [startingHumanity, setStartingHumanity] = useState(false);
  const [verifyingGitcoin, setVerifyingGitcoin] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionLink, setActionLink] = useState<{ href: string; label: string } | null>(null);
  const onBadgesLoadedRef = useRef(onBadgesLoaded);
  onBadgesLoadedRef.current = onBadgesLoaded;

  const loadBadges = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (mode === "self" && !authenticated) {
        setPayload(null);
        setLoading(false);
        return;
      }
      if (mode === "public" && !username?.trim()) {
        setPayload(null);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        let res: Response;
        if (mode === "self") {
          const token = await getAccessToken();
          if (!token || signal?.aborted) {
            if (!signal?.aborted) {
              setLoading(false);
              setRefreshing(false);
            }
            return;
          }
          res = await apiFetch("/users/me/badges", {
            method: "GET",
            token,
            cache: "no-store",
            signal,
          });
        } else {
          res = await apiFetch(
            `/users/badges/${encodeURIComponent(username!.trim())}`,
            {
              method: "GET",
              signal,
            },
          );
        }
        if (!res.ok) {
          throw new Error(`Unable to load badges (${res.status})`);
        }
        const text = await res.text();
        const data = (text ? JSON.parse(text) : null) as UserBadgesPayload | null;
        if (!signal?.aborted) {
          setPayload(data);
          if (data && onBadgesLoadedRef.current) onBadgesLoadedRef.current(data);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load badges");
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [mode, authenticated, username, getAccessToken],
  );

  // Refetch whenever auth, username, or linked accounts change (e.g. right after Connect X / Wallet).
  const linkedAccountSig = useMemo(() => {
    if (mode !== "self") return "";
    const accounts = privyUser?.linkedAccounts ?? [];
    return accounts
      .map((a) => `${a.type || ""}:${a.address || a.username || ""}`)
      .join("|") + `#w:${wallets.length}`;
  }, [mode, privyUser, wallets.length]);

  useEffect(() => {
    const controller = new AbortController();
    void loadBadges(controller.signal, false);
    return () => controller.abort();
  }, [loadBadges, linkedAccountSig]);

  // Merge live client-side Privy linked accounts on "self" mode for zero-latency UI unlock.
  const effectivePayload = useMemo<UserBadgesPayload | null>(() => {
    if (!payload) return null;
    if (mode !== "self") return payload;

    const linked = privyUser?.linkedAccounts ?? [];
    const clientTwitterAcc = linked.find(
      (a) => (a.type || "").toLowerCase() === "twitter_oauth",
    );
    const clientTwitterConnected = Boolean(
      clientTwitterAcc || privyUser?.twitter?.username,
    );
    const clientTwitterUsername =
      (clientTwitterAcc?.username || privyUser?.twitter?.username || "")
        .trim()
        .replace(/^@+/, "") || null;

    const normalizedWallets = collectLinkedWallets(privyUser, wallets);
    const hasSol = normalizedWallets.some((w) => w.chainType === "solana");
    const hasEth = normalizedWallets.some((w) => w.chainType === "ethereum");
    const clientWalletConnected = hasSol || hasEth;
    const clientMultiChain = hasSol && hasEth;

    const twitterConnected = payload.twitterConnected || clientTwitterConnected;
    const twitterUsername = payload.twitterUsername || clientTwitterUsername;
    const walletConnected = payload.walletConnected || clientWalletConnected;

    const badges = payload.badges.map((b) => {
      if (b.id === "x_connected" && twitterConnected && !b.unlocked) {
        return { ...b, unlocked: true, action: undefined };
      }
      if (b.id === "wallet_connected" && walletConnected && !b.unlocked) {
        return { ...b, unlocked: true, action: undefined };
      }
      if (b.id === "multichain" && clientMultiChain && !b.unlocked) {
        return {
          ...b,
          unlocked: true,
          action: undefined,
          progress: { current: 2, target: 2, unit: "chains" },
        };
      }
      return b;
    });

    const unlockedCount = badges.reduce((sum, b) => sum + (b.unlocked ? 1 : 0), 0);
    return {
      ...payload,
      twitterConnected,
      twitterUsername,
      walletConnected,
      unlockedCount,
      badges,
    };
  }, [payload, mode, privyUser, wallets]);

  const handleBadgeAction = (action?: BadgeActionType) => {
    if (!action || mode !== "self") return;
    setActionNotice(null);
    setActionLink(null);
    if (action === "connect_x") {
      try {
        linkTwitter();
      } catch {
        setActionNotice(
          "X account linking is opening via Privy. If it did not open, ensure X OAuth is enabled in your Privy app settings.",
        );
      }
      return;
    }
    if (action === "connect_wallet") {
      linkWallet("ethereum-and-solana");
      return;
    }
    if (action === "verify_humanity") {
      if (startingHumanity || effectivePayload?.humanityConfigured === false) return;
      void (async () => {
        setStartingHumanity(true);
        try {
          const token = await getAccessToken();
          if (!token) {
            setActionNotice("Sign in again to start Humanity Protocol hand scan verification.");
            setStartingHumanity(false);
            return;
          }
          setActionNotice("Opening Humanity Protocol hand scan verification…");
          await startHumanityHandScan(token, "/profile/badges");
        } catch (err) {
          setActionNotice(
            err instanceof Error
              ? err.message
              : "Could not start Humanity Protocol verification.",
          );
          setStartingHumanity(false);
        }
      })();
      return;
    }
    if (action === "verify_gitcoin") {
      if (verifyingGitcoin || effectivePayload?.gitcoinConfigured === false) return;
      void (async () => {
        setVerifyingGitcoin(true);
        try {
          const token = await getAccessToken();
          if (!token) {
            setActionNotice("Sign in again to verify your Gitcoin Passport.");
            return;
          }
          setActionNotice("Checking your Gitcoin Passport score…");
          const res = await verifyGitcoinPassport(token);
          if (res.humanVerification) {
            emitHumanityStatusUpdate(res.humanVerification);
          }
          setActionNotice(
            `✓ Gitcoin Passport verified (score ${res.score.toFixed(1)} / ${res.threshold})! Unlocked the 🪪 Gitcoin Passport badge & Prize Pool payout eligibility.`,
          );
          await loadBadges(undefined, true);
        } catch (err: unknown) {
          const maybeCode =
            typeof err === "object" && err !== null && "code" in err
              ? String((err as { code?: unknown }).code || "")
              : "";
          if (maybeCode === "GITCOIN_NO_ETH_WALLET") {
            linkWallet("ethereum-only");
          } else if (maybeCode === "GITCOIN_SCORE_TOO_LOW") {
            setActionLink({
              href: "https://app.passport.xyz",
              label: "Open app.passport.xyz →",
            });
          }
          setActionNotice(
            err instanceof Error
              ? err.message
              : "Could not verify Gitcoin Passport right now.",
          );
        } finally {
          setVerifyingGitcoin(false);
        }
      })();
      return;
    }
    if (action === "fund_usdc") {
      if (onNavigateSection) {
        onNavigateSection("usdc-wallets");
        return;
      }
      const el = document.getElementById("usdc-wallets");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (action === "verify_og69") {
      if (onNavigateSection) {
        onNavigateSection("connected-wallets");
        return;
      }
      const el = document.getElementById("connected-wallets");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (action === "edit_bio") {
      if (onNavigateSection) {
        onNavigateSection("account-bio-section");
        return;
      }
      const el = document.getElementById("account-bio-section");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const actionButtonLabel = (action?: BadgeActionType): string | null => {
    switch (action) {
      case "connect_x":
        return "Connect X →";
      case "connect_wallet":
        return "Connect Wallet →";
      case "verify_humanity":
        if (startingHumanity) return "Opening Humanity…";
        if (effectivePayload?.humanityConfigured === false) return "Humanity Setup Pending";
        return "Verify Hand Scan →";
      case "verify_gitcoin":
        if (verifyingGitcoin) return "Checking Passport…";
        if (effectivePayload?.gitcoinConfigured === false) return "Gitcoin Setup Pending";
        return "Verify Gitcoin Passport →";
      case "fund_usdc":
        return "Fund USDC Wallet →";
      case "verify_og69":
        return "Verify OG69 →";
      case "edit_bio":
        return "Complete Bio →";
      default:
        return null;
    }
  };

  if (loading && !effectivePayload) {
    return (
      <div
        style={{
          margin: "14px 0",
          padding: "14px",
          backgroundColor: "#ffffff",
          border: "1px solid #d5dede",
          borderRadius: "6px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
          color: "#828282",
        }}
      >
        Loading badges...
      </div>
    );
  }

  if (error || !effectivePayload) {
    if (!error) return null;
    return (
      <div
        id="user-badges"
        style={{
          margin: "14px 0",
          padding: "14px",
          backgroundColor: "#ffffff",
          border: "1px solid #d5dede",
          borderRadius: "6px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
        }}
      >
        <div style={{ color: "#c00", marginBottom: "8px" }}>{error}</div>
        <button
          type="button"
          onClick={() => void loadBadges(undefined, false)}
          style={{ fontSize: "11px", padding: "4px 10px", cursor: "pointer" }}
        >
          Retry
        </button>
      </div>
    );
  }

  const earnedBadges = effectivePayload.badges.filter((b) => b.unlocked);
  const completionPct =
    effectivePayload.totalCount > 0
      ? Math.round((effectivePayload.unlockedCount / effectivePayload.totalCount) * 100)
      : 0;

  const filteredBadges = effectivePayload.badges.filter((b) => {
    if (filter === "all") return true;
    if (filter === "earned") return b.unlocked;
    return b.category === filter;
  });

  // Sort unlocked first when viewing All or a specific category so earned badges shine at the top.
  const displayedBadges = [...filteredBadges].sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    return 0;
  });

  return (
    <div
      id="user-badges"
      style={{
        margin: "14px 0",
        padding: "14px",
        backgroundColor: "#ffffff",
        border: "1px solid #d5dede",
        borderRadius: "6px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "12px",
        boxSizing: "border-box",
      }}
    >
      {/* Header Row */}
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
        <div>
          <strong style={{ fontSize: "13px", color: "#111" }}>
            🏅 Commenter Badges ({effectivePayload.unlockedCount} / {effectivePayload.totalCount})
          </strong>
          {effectivePayload.twitterConnected && effectivePayload.twitterUsername ? (
            <a
              href={`https://x.com/${encodeURIComponent(effectivePayload.twitterUsername)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                marginLeft: "8px",
                fontSize: "11px",
                color: "#053eff",
                textDecoration: "none",
                backgroundColor: "#eef3ff",
                border: "1px solid #c9dafd",
                borderRadius: "10px",
                padding: "1px 7px",
                fontWeight: 700,
              }}
            >
              🐦 @{effectivePayload.twitterUsername}
            </a>
          ) : null}
          <div style={{ fontSize: "11px", color: "#666", marginTop: "3px" }}>
            {mode === "self"
              ? `Unlock ${effectivePayload.totalCount} collectible emoji badges by verifying accounts, commenting, earning karma & USDC reputation.`
              : `${effectivePayload.username} has unlocked ${effectivePayload.unlockedCount} of ${effectivePayload.totalCount} TopNews badges (${completionPct}%).`}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          {mode === "self" && !effectivePayload.twitterConnected && (
            <button
              type="button"
              onClick={() => handleBadgeAction("connect_x")}
              style={{
                padding: "4px 9px",
                backgroundColor: "#111",
                color: "#fff",
                border: "none",
                borderRadius: "4px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              🐦 Connect X
            </button>
          )}
          {mode === "self" && !effectivePayload.humanityVerified && (
            <button
              type="button"
              disabled={startingHumanity || effectivePayload.humanityConfigured === false}
              onClick={() => handleBadgeAction("verify_humanity")}
              style={{
                padding: "4px 9px",
                backgroundColor:
                  effectivePayload.humanityConfigured === false ? "#99a6a6" : "#0d7a4f",
                color: "#fff",
                border: "none",
                borderRadius: "4px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: startingHumanity
                  ? "wait"
                  : effectivePayload.humanityConfigured === false
                    ? "not-allowed"
                    : "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {startingHumanity ? "Opening Humanity…" : "🖐️ Verify Hand Scan (Humanity)"}
            </button>
          )}
          {mode === "self" && !effectivePayload.gitcoinVerified && (
            <button
              type="button"
              disabled={verifyingGitcoin || effectivePayload.gitcoinConfigured === false}
              onClick={() => handleBadgeAction("verify_gitcoin")}
              style={{
                padding: "4px 9px",
                backgroundColor:
                  effectivePayload.gitcoinConfigured === false ? "#99a6a6" : "#053eff",
                color: "#fff",
                border: "none",
                borderRadius: "4px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: verifyingGitcoin
                  ? "wait"
                  : effectivePayload.gitcoinConfigured === false
                    ? "not-allowed"
                    : "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {verifyingGitcoin ? "Checking Passport…" : "🪪 Verify Gitcoin Passport"}
            </button>
          )}
          {mode === "self" && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadBadges(undefined, true)}
              style={{
                padding: "4px 9px",
                backgroundColor: "#f0f4f4",
                color: "#111",
                border: "1px solid #cfd8d8",
                borderRadius: "4px",
                fontSize: "11px",
                cursor: refreshing ? "wait" : "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {refreshing ? "Refreshing..." : "↻ Refresh"}
            </button>
          )}
          {mode === "public" && (
            <button
              type="button"
              onClick={() => {
                setExpandedPublic((prev) => {
                  const next = !prev;
                  if (next) setFilter("all");
                  else setFilter("earned");
                  return next;
                });
              }}
              style={{
                padding: "4px 9px",
                backgroundColor: "#f0f4f4",
                color: "#111",
                border: "1px solid #cfd8d8",
                borderRadius: "4px",
                fontSize: "11px",
                cursor: "pointer",
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {expandedPublic ? "Show Earned Only" : `Browse All ${effectivePayload.totalCount} Badges`}
            </button>
          )}
        </div>
      </div>

      {/* Overall progress bar */}
      <div
        style={{
          height: "6px",
          backgroundColor: "#eaefef",
          borderRadius: "999px",
          overflow: "hidden",
          marginBottom: "10px",
        }}
      >
        <div
          style={{
            width: `${Math.max(completionPct, effectivePayload.unlockedCount > 0 ? 3 : 0)}%`,
            height: "100%",
            backgroundColor: "#0d7a4f",
            transition: "width 240ms ease",
          }}
        />
      </div>

      {/* Earned Emoji Showcase Strip */}
      {earnedBadges.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            marginBottom: "12px",
            padding: "8px 10px",
            backgroundColor: "#f7fafa",
            border: "1px solid #e2ebeb",
            borderRadius: "5px",
          }}
        >
          {earnedBadges.map((b) => {
            const rs = RARITY_STYLES[b.rarity];
            return (
              <span
                key={`pill-${b.id}`}
                title={`${b.name} (${rs.label}): ${b.description}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "3px 8px",
                  borderRadius: "999px",
                  border: `1px solid ${rs.border}`,
                  backgroundColor: rs.bg,
                  fontSize: "11px",
                  fontWeight: 700,
                  color: "#111",
                  whiteSpace: "nowrap",
                }}
              >
                <span style={{ fontSize: "13px", lineHeight: 1 }}>{b.emoji}</span>
                <span>{b.name}</span>
              </span>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            marginBottom: "10px",
            padding: "8px 10px",
            backgroundColor: "#fafafa",
            border: "1px dashed #d5dede",
            borderRadius: "5px",
            fontSize: "11px",
            color: "#666",
          }}
        >
          {mode === "self"
            ? "No badges unlocked yet — connect X, connect a wallet, complete a Humanity Protocol hand scan, or post your first comment to earn your first badge!"
            : "No badges unlocked yet."}
        </div>
      )}

      {actionNotice ? (
        <div
          style={{
            marginBottom: "10px",
            padding: "7px 10px",
            backgroundColor: "#eef3ff",
            border: "1px solid #c9dafd",
            borderRadius: "4px",
            fontSize: "11px",
            color: "#10327a",
          }}
        >
          {actionNotice}
          {actionLink ? (
            <>
              {" "}
              <a
                href={actionLink.href}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#053eff", fontWeight: 700, textDecoration: "underline" }}
              >
                {actionLink.label}
              </a>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Full interactive 40-badge grid (always visible on own /profile, expandable on public /user/:username) */}
      {(mode === "self" || expandedPublic) && (
        <>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "5px",
              marginBottom: "10px",
            }}
          >
            {CATEGORY_TABS.map((tab) => {
              const active = filter === tab.key;
              const label =
                tab.key === "all"
                  ? `All (${effectivePayload.totalCount})`
                  : tab.key === "earned"
                    ? `Earned (${effectivePayload.unlockedCount})`
                    : tab.label;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  style={{
                    padding: "4px 9px",
                    borderRadius: "4px",
                    border: active ? "1px solid #053eff" : "1px solid #d5dede",
                    backgroundColor: active ? "#053eff" : "#f5f8f8",
                    color: active ? "#ffffff" : "#222",
                    fontSize: "11px",
                    fontWeight: active ? 700 : 400,
                    cursor: "pointer",
                    fontFamily: "Verdana, Geneva, sans-serif",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {displayedBadges.length === 0 ? (
            <div style={{ fontSize: "11px", color: "#828282", padding: "6px 2px" }}>
              No badges in this category yet.
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))",
                gap: "8px",
              }}
            >
              {displayedBadges.map((b) => {
                const rs = RARITY_STYLES[b.rarity];
                const pct =
                  b.progress && b.progress.target > 0
                    ? Math.min(100, Math.round((b.progress.current / b.progress.target) * 100))
                    : b.unlocked
                      ? 100
                      : 0;
                const ctaLabel =
                  mode === "self" && !b.unlocked ? actionButtonLabel(b.action) : null;
                const ctaWaiting =
                  (b.action === "verify_humanity" && startingHumanity) ||
                  (b.action === "verify_gitcoin" && verifyingGitcoin);
                const ctaUnconfigured =
                  (b.action === "verify_humanity" &&
                    effectivePayload.humanityConfigured === false) ||
                  (b.action === "verify_gitcoin" &&
                    effectivePayload.gitcoinConfigured === false);
                const ctaDisabled = ctaWaiting || ctaUnconfigured;

                return (
                  <div
                    key={b.id}
                    style={{
                      border: `1px solid ${b.unlocked ? rs.border : "#e2e7e7"}`,
                      backgroundColor: b.unlocked ? rs.bg : "#fafafa",
                      borderRadius: "6px",
                      padding: "9px 10px",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: "6px",
                      opacity: b.unlocked ? 1 : 0.78,
                      boxSizing: "border-box",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "6px",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "22px",
                            lineHeight: 1,
                            filter: b.unlocked ? "none" : "grayscale(75%)",
                          }}
                          aria-hidden="true"
                        >
                          {b.emoji}
                        </span>
                        <span
                          style={{
                            fontSize: "9.5px",
                            fontWeight: 700,
                            padding: "1px 6px",
                            borderRadius: "999px",
                            backgroundColor: b.unlocked ? "#daf4e8" : rs.tagBg,
                            color: b.unlocked ? "#0e6b45" : rs.tagColor,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {b.unlocked ? `✓ ${rs.label}` : rs.label}
                        </span>
                      </div>

                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: "11.5px",
                          color: b.unlocked ? "#111" : "#444",
                          marginTop: "6px",
                        }}
                      >
                        {b.name}
                      </div>
                      <div
                        style={{
                          fontSize: "10.5px",
                          color: "#666",
                          lineHeight: 1.35,
                          marginTop: "2px",
                        }}
                      >
                        {b.description}
                      </div>
                    </div>

                    <div>
                      {b.progress && !b.unlocked ? (
                        <div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: "9.5px",
                              color: "#666",
                              marginBottom: "3px",
                            }}
                          >
                            <span>
                              {formatProgressValue(b.progress.current, b.progress.unit)} /{" "}
                              {formatProgressValue(b.progress.target, b.progress.unit)}{" "}
                              {b.progress.unit !== "USDC" ? b.progress.unit : ""}
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div
                            style={{
                              height: "4px",
                              backgroundColor: "#e3e8e8",
                              borderRadius: "999px",
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                width: `${pct}%`,
                                height: "100%",
                                backgroundColor: "#053eff",
                              }}
                            />
                          </div>
                        </div>
                      ) : null}

                      {ctaLabel ? (
                        <button
                          type="button"
                          disabled={ctaDisabled}
                          onClick={() => handleBadgeAction(b.action)}
                          style={{
                            marginTop: b.progress ? "6px" : "2px",
                            width: "100%",
                            padding: "4px 8px",
                            backgroundColor: ctaUnconfigured ? "#99a6a6" : "#053eff",
                            color: "#fff",
                            border: "none",
                            borderRadius: "4px",
                            fontSize: "10.5px",
                            fontWeight: 700,
                            cursor: ctaWaiting
                              ? "wait"
                              : ctaUnconfigured
                                ? "not-allowed"
                                : "pointer",
                            opacity: ctaDisabled ? 0.8 : 1,
                            fontFamily: "Verdana, Geneva, sans-serif",
                          }}
                        >
                          {ctaLabel}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
