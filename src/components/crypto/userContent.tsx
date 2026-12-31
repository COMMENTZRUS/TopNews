import React, { useCallback, useRef, useState, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { apiFetch, fetchByIdsChunked, isAbortError } from "../../lib/apiClient";
import { microUsdcStringToNumber } from "../../lib/commentProtocol/l1Money";
import { itemThreadHref, pathPrefixForCategoryKey } from "../../lib/itemThreadPath";
import { timeSince } from "../../lib/safeUrl";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import { HumanityVerifiedBadge } from "../commentProtocol/HumanityVerifiedBadge";
import { ConnectedWalletsPanel } from "./ConnectedWalletsPanel";
import { UserBadgesPanel, type UserBadgesPayload } from "./UserBadgesPanel";

interface User {
  id?: string;
  _id?: string;
  username: string;
  about?: string;
  createdAt: string;
  points?: number;
  reputationUsdc?: number;
  og69Verified?: boolean;
  humanityVerified?: boolean;
  dmMode?: string;
  dmMinReputationUsdc?: number;
  dmPriceUsdc?: number;
  submissions?: string[];
  comments?: string[];
  protocolCommentsCount?: number;
  totalComments?: number;
}

interface UserCommentRow {
  _id?: string;
  id?: string;
  comment?: string;
  item?: string;
  category?: string;
  points?: number;
  createdAt?: string;
}

const IndexSelectedUser: React.FC = () => {
  const { authenticated, logout, linkWallet, getAccessToken } = usePrivy();
  const { username: viewerUsername } = useViewerSession();
  const [user, setUser] = useState<User | null>(null);
  const [streakDays, setStreakDays] = useState(0);
  const [badgesReputationUsdc, setBadgesReputationUsdc] = useState(0);
  const [badgesTotalComments, setBadgesTotalComments] = useState(0);
  const [l1ProofReputationUsdc, setL1ProofReputationUsdc] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [userComments, setUserComments] = useState<UserCommentRow[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { id } = useParams<{ id: string }>();
  // M-14: Guard comments toggle against cross-user navigation races.
  const activeHandleRef = useRef<string | undefined>(id);
  activeHandleRef.current = id;
  const commentsAbortRef = useRef<AbortController | null>(null);

  const handleBadgesLoaded = useCallback((payload: UserBadgesPayload) => {
    if (typeof payload.reputationUsdc === "number" && Number.isFinite(payload.reputationUsdc)) {
      setBadgesReputationUsdc(payload.reputationUsdc);
    }
    if (typeof payload.streakDays === "number" && payload.streakDays > 0) {
      setStreakDays((prev) => Math.max(prev, payload.streakDays));
    }
    if (typeof payload.totalComments === "number" && Number.isFinite(payload.totalComments) && payload.totalComments > 0) {
      setBadgesTotalComments((prev) => Math.max(prev, payload.totalComments));
    }
  }, []);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    commentsAbortRef.current?.abort();
    commentsAbortRef.current = null;
    setLoading(true);
    setUser(null);
    setStreakDays(0);
    setBadgesReputationUsdc(0);
    setBadgesTotalComments(0);
    setL1ProofReputationUsdc(0);
    setShowComments(false);
    setUserComments([]);
    setCommentsLoading(false);
    setCommentsError(null);
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await apiFetch(
          `/users/findProtected/${encodeURIComponent(id)}`,
          { method: "GET", signal: controller.signal },
        );
        if (!response.ok) throw new Error(`Error: ${response.status}`);
        const text = await response.text();
        const data = text ? (JSON.parse(text) as User | null) : null;
        if (!controller.signal.aborted) {
          setUser(data);
          if (data?.username) {
            void apiFetch(
              `/wallets/author-badges?usernames=${encodeURIComponent(data.username)}`,
              { signal: controller.signal },
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((badges: Record<string, { streakDays?: number }> | null) => {
                if (!controller.signal.aborted && badges) {
                  const fetchedStreak = Number(badges[data.username]?.streakDays ?? 0);
                  if (fetchedStreak > 0) {
                    setStreakDays((prev) => Math.max(prev, fetchedStreak));
                  }
                }
              })
              .catch(() => undefined);

            void apiFetch(
              `/users/reputation-proof/${encodeURIComponent(data.username)}`,
              { signal: controller.signal },
            )
              .then((r) => (r.ok ? r.json() : null))
              .then(
                (
                  proofRes: {
                    localReputationUsdc?: number;
                    entry?: { reputationMicroUsdc?: string } | null;
                  } | null,
                ) => {
                  if (controller.signal.aborted || !proofRes) return;
                  const l1Rep = microUsdcStringToNumber(proofRes.entry?.reputationMicroUsdc);
                  const localRep =
                    typeof proofRes.localReputationUsdc === "number" &&
                    Number.isFinite(proofRes.localReputationUsdc)
                      ? proofRes.localReputationUsdc
                      : 0;
                  const mergedRep = Math.max(l1Rep, localRep);
                  if (mergedRep > 0) {
                    setL1ProofReputationUsdc(mergedRep);
                  }
                },
              )
              .catch(() => undefined);
          }
        }
      } catch (error) {
        if (isAbortError(error)) return;
        console.error("Fetch error:", error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      commentsAbortRef.current?.abort();
      commentsAbortRef.current = null;
    };
  }, [id, refreshNonce]);

  const handleToggleComments = async () => {
    if (showComments) {
      commentsAbortRef.current?.abort();
      commentsAbortRef.current = null;
      setShowComments(false);
      setCommentsLoading(false);
      return;
    }
    setShowComments(true);
    if (!user?.username || userComments.length > 0) return;
    commentsAbortRef.current?.abort();
    const controller = new AbortController();
    commentsAbortRef.current = controller;
    const targetHandle = id;
    const isStale = () => controller.signal.aborted || activeHandleRef.current !== targetHandle;

    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const publicRes = await apiFetch(
        `/users/public/${encodeURIComponent(user.username)}/comments`,
        { method: "GET", signal: controller.signal },
      );
      if (isStale()) return;
      if (publicRes.ok) {
        const payload = (await publicRes.json().catch(() => null)) as {
          totalComments?: number;
          comments?: UserCommentRow[];
        } | null;
        if (isStale()) return;
        if (payload && Array.isArray(payload.comments)) {
          if (typeof payload.totalComments === "number" && payload.totalComments > 0) {
            setBadgesTotalComments((prev) => Math.max(prev, payload.totalComments ?? 0));
          }
          setUserComments(payload.comments);
          return;
        }
      }
      const ids = Array.isArray(user?.comments) ? user.comments : [];
      if (ids.length === 0) return;
      const token = authenticated ? await getAccessToken().catch(() => null) : null;
      if (isStale()) return;
      const rows = await fetchByIdsChunked<UserCommentRow>({
        path: "/comments/comments/findbyIds",
        bodyKey: "comments",
        ids,
        token,
        signal: controller.signal,
      });
      if (isStale()) return;
      setUserComments(rows);
    } catch (err) {
      if (isAbortError(err) || isStale()) return;
      setCommentsError(err instanceof Error ? err.message : "Failed to load comments.");
    } finally {
      if (commentsAbortRef.current === controller) {
        commentsAbortRef.current = null;
      }
      if (!isStale()) {
        setCommentsLoading(false);
      }
    }
  };

  if (loading) return <div>Loading...</div>;
  if (!user) return <div>No such user.</div>;

  const submissionCount = Array.isArray(user.submissions) ? user.submissions.length : 0;
  const legacyCommentCount = Array.isArray(user.comments) ? user.comments.length : 0;
  const commentCount = Math.max(
    legacyCommentCount,
    Number(user.totalComments ?? 0) || 0,
    legacyCommentCount + (Number(user.protocolCommentsCount ?? 0) || 0),
    badgesTotalComments,
    userComments.length,
  );
  const effectiveReputationUsdc = Math.max(
    user.reputationUsdc ?? 0,
    badgesReputationUsdc,
    l1ProofReputationUsdc,
  );
  const isOwnProfile = Boolean(
    authenticated &&
      viewerUsername &&
      viewerUsername.trim().toLowerCase() === user.username.trim().toLowerCase(),
  );

  return (
    <div>
      <table border={0} cellPadding={2} cellSpacing={0}>
        <tbody>
          <tr>
            <td style={{ color: "#828282", paddingRight: "10px", verticalAlign: "top" }}>user:</td>
            <td>
              {user.username}
              <Og69Badge verified={user.og69Verified} />
              <HumanityVerifiedBadge verified={user.humanityVerified} />
              <StreakBadge days={streakDays} />
              {isOwnProfile && (
                <span style={{ marginLeft: "10px" }}>
                  <button
                    type="button"
                    onClick={() => linkWallet("ethereum-and-solana")}
                    style={{
                      backgroundColor: "#053eff",
                      color: "#fff",
                      border: "none",
                      borderRadius: "4px",
                      padding: "3px 9px",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    + Connect Wallet
                  </button>{" "}
                  <Link
                    to="/profile"
                    style={{ fontSize: "11px", color: "#053eff", textDecoration: "underline", marginLeft: "4px" }}
                  >
                    edit profile &amp; USDC wallets
                  </Link>{" "}
                  <button
                    type="button"
                    onClick={() => void logout()}
                    style={{
                      backgroundColor: "#fff",
                      color: "#b00020",
                      border: "1px solid #e0b4b4",
                      borderRadius: "4px",
                      padding: "3px 8px",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                      marginLeft: "6px",
                      fontFamily: "Verdana, Geneva, sans-serif",
                    }}
                  >
                    Log Out
                  </button>
                </span>
              )}
            </td>
          </tr>
          <tr>
            <td style={{ color: "#828282", paddingRight: "10px", verticalAlign: "top" }}>created:</td>
            <td>{new Date(user.createdAt).toLocaleDateString()}</td>
          </tr>
          <tr>
            <td style={{ color: "#828282", paddingRight: "10px", verticalAlign: "top" }}>karma:</td>
            <td>{user.points ?? 0}</td>
          </tr>
          <tr>
            <td style={{ color: "#828282", paddingRight: "10px", verticalAlign: "top" }}>reputation:</td>
            <td>${effectiveReputationUsdc.toFixed(2)} USDC</td>
          </tr>
          <tr>
            <td style={{ color: "#828282", paddingRight: "10px", verticalAlign: "top" }}>about:</td>
            <td>{user.about || ""}</td>
          </tr>
          <tr>
            <td />
            <td style={{ paddingTop: "8px" }}>
              <div>
                <Link
                  to={`/user-submissions?user=${encodeURIComponent(user.username)}`}
                  onClick={() => localStorage.setItem("SelectedUser", user.username)}
                  style={{ textDecoration: "underline", color: "#000" }}
                >
                  submissions ({submissionCount})
                </Link>
              </div>
              <div style={{ marginTop: "4px" }}>
                <a
                  href="#comments"
                  onClick={(e) => {
                    e.preventDefault();
                    void handleToggleComments();
                  }}
                  style={{ textDecoration: "underline", color: "#000", cursor: "pointer" }}
                >
                  comments ({commentCount})
                </a>
              </div>
              <div style={{ marginTop: "4px" }}>
                <Link
                  to={`/messages/${encodeURIComponent(user.username)}`}
                  style={{ textDecoration: "underline", color: "#000" }}
                >
                  send message
                </Link>
                {user.dmMode === "paid" && (user.dmPriceUsdc ?? 0) > 0 ? (
                  <span style={{ fontSize: "10px", color: "#828282", marginLeft: "6px" }}>
                    (${(user.dmPriceUsdc ?? 0).toFixed(2)} USDC)
                  </span>
                ) : user.dmMode === "reputation" && (user.dmMinReputationUsdc ?? 0) > 0 ? (
                  <span style={{ fontSize: "10px", color: "#828282", marginLeft: "6px" }}>
                    (min ${(user.dmMinReputationUsdc ?? 0).toFixed(2)} rep)
                  </span>
                ) : null}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <UserBadgesPanel
        mode="public"
        username={user.username}
        onBadgesLoaded={handleBadgesLoaded}
      />
      {isOwnProfile && (
        <ConnectedWalletsPanel
          og69Verified={user.og69Verified}
          onOg69Updated={() => setRefreshNonce((n) => n + 1)}
        />
      )}
      {showComments ? (
        <div style={{ marginTop: "14px", paddingLeft: "4px" }}>
          {commentsLoading ? (
            <div style={{ fontSize: "12px", color: "#828282" }}>Loading comments...</div>
          ) : commentsError ? (
            <div style={{ fontSize: "12px", color: "#c00" }}>{commentsError}</div>
          ) : userComments.length === 0 ? (
            <div style={{ fontSize: "12px", color: "#828282" }}>No comments yet.</div>
          ) : (
            userComments.map((c, idx) => {
              const cid = String(c._id ?? c.id ?? idx);
              const prefix = pathPrefixForCategoryKey(c.category ?? "Crypto");
              return (
                <div key={cid} style={{ marginBottom: "10px" }}>
                  <div className="comhead" style={{ fontSize: "10px", color: "#828282" }}>
                    {user.username} | {timeSince(c.createdAt)} | {c.points ?? 0}{" "}
                    {(c.points ?? 0) === 1 ? "point" : "points"}
                    {c.item ? (
                      <>
                        {" | "}
                        <Link to={itemThreadHref(prefix, String(c.item))}>context</Link>
                      </>
                    ) : null}
                  </div>
                  <div className="commtext c00" style={{ marginTop: "2px" }}>
                    {c.comment}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
};

export default IndexSelectedUser;
