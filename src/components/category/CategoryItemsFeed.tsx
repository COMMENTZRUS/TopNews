import { usePrivy } from "@privy-io/react-auth";
import React, { lazy, Suspense, useCallback, useEffect, useState, startTransition } from "react";
import { Link } from "react-router-dom";
import { SublineModerationLink } from "../ModerationAnchors";
import { getApiBase } from "../../lib/apiBase";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";
import { displayItemEmoji } from "../../lib/submitEmojis";

const PanoramaFilmReelAd = lazy(() => import("../PanoramaFilmReelAd"));
const PanoramaCreatorVideo = lazy(() => import("../PanoramaCreatorVideo"));
/** Keep in sync with `PanoramaFilmReelAd` export. */
const PANORAMA_FILM_REEL_EVERY_N_ROWS = 20;

const PANORAMA_CREATOR_VIDEO_ID = String(import.meta.env.VITE_PANORAMA_CREATOR_VIDEO_ID || "").trim();

export type CategoryItemsListMode = "main" | "newest" | "ask" | "show";

const ENDPOINTS: Record<CategoryItemsListMode, string> = {
  main: "items/main/pages/cat",
  newest: "items/newest/pages/cat",
  ask: "items/ask/pages/cat",
  show: "items/show/pages/cat",
};

type Props = { categoryKey: string; mode: CategoryItemsListMode; pathPrefix?: string };

type FeedItem = {
  _id?: string;
  id?: string;
  url?: string;
  title?: string;
  author?: string;
  points?: number;
  createdAt?: string;
  emoji?: string;
  comments?: unknown;
};

const stripToDomain = (url: string) => {
  if (!url) return "";
  try {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const hostname = new URL(normalized).hostname;
    const domain = hostname.replace(/^www\./, "");
    const parts = domain.split(".");
    return parts.length >= 2 ? parts.slice(-2).join(".") : domain;
  } catch {
    return "";
  }
};

const timeSince = (date: Date) => {
  const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
  let interval = seconds / 31536000;
  if (interval > 1) return `${Math.floor(interval)} years ago`;
  interval = seconds / 2592000;
  if (interval > 1) return `${Math.floor(interval)} months ago`;
  interval = seconds / 86400;
  if (interval > 1) return `${Math.floor(interval)} days ago`;
  interval = seconds / 3600;
  if (interval > 1) return `${Math.floor(interval)} hours ago`;
  interval = seconds / 60;
  if (interval > 1) return `${Math.floor(interval)} minutes ago`;
  return `${Math.floor(seconds)} seconds ago`;
};

interface UserProtectedData {
  username: string;
  upvotedSubmissions: string[];
}

async function fetchPage(
  pageNum: number,
  categoryKey: string,
  mode: CategoryItemsListMode
): Promise<FeedItem[] | undefined> {
  const base = getApiBase();
  try {
    const response = await fetch(`${base}/${ENDPOINTS[mode]}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageNumber: pageNum || 0, cat: categoryKey }),
    });
    if (!response.ok) throw new Error(`Error: ${response.status}`);
    return (await response.json()) as FeedItem[];
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

async function fetchMainTop(
  categoryKey: string,
  limit = 100,
): Promise<FeedItem[] | undefined> {
  const base = getApiBase();
  try {
    const response = await fetch(`${base}/items/main/top/cat`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cat: categoryKey, limit }),
    });
    if (!response.ok) throw new Error(`Error: ${response.status}`);
    return (await response.json()) as FeedItem[];
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

/** Legacy fallback when the bulk endpoint is unavailable. */
async function fetchTopHundredMerged(categoryKey: string) {
  const pageRequests = [0, 1, 2, 3].map((pageNum) => fetchPage(pageNum, categoryKey, "main"));
  const pages = await Promise.all(pageRequests);
  return pages.flatMap((page) => page || []).slice(0, 100);
}

const CategoryItemsFeed: React.FC<Props> = ({ categoryKey, mode, pathPrefix: pathPrefixProp }) => {
  /** API `cat` + `tnCommentCategory`: pathname override for hub URLs, else parent `categoryKey` (see `CategoryInstancePage`). */
  const feedKey = resolveCategoryFeedKey(categoryKey);
  /** Authoritative thread URL base — prefer route `pathPrefix` so `/degen/gangsta-rap/item/:id` matches the instance shell. */
  const itemPathPrefix = pathPrefixProp ?? pathPrefixForCategoryKey(feedKey);
  const [users, setUsers] = useState<FeedItem[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [upvotedSubmissionIds, setUpvotedSubmissionIds] = useState<Set<string>>(() => new Set());
  const { login, authenticated } = usePrivy();

  const refreshUpvotedIds = useCallback(async (): Promise<void> => {
    const username = localStorage.getItem("username");
    if (!username || !authenticated) {
      setUpvotedSubmissionIds(new Set());
      return;
    }
    const USER_URL = `${getApiBase()}/users/findProtected/${username}`;
    try {
      const response = await fetch(USER_URL, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error(`Error: ${response.status}`);
      const data: UserProtectedData = await response.json();
      const ids = Array.isArray(data.upvotedSubmissions)
        ? data.upvotedSubmissions.map((id) => String(id))
        : [];
      setUpvotedSubmissionIds(new Set(ids));
    } catch (error) {
      console.error("Fetch error:", error);
    }
  }, [authenticated]);

  useEffect(() => {
    setCurrentPage(0);
  }, [feedKey, mode]);

  const pageForFetch = mode === "main" ? 0 : currentPage;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (mode === "main") {
        let data = await fetchMainTop(feedKey);
        if (data === undefined) {
          data = await fetchTopHundredMerged(feedKey);
        }
        if (!cancelled) startTransition(() => setUsers(data || []));
      } else {
        const data = await fetchPage(pageForFetch, feedKey, mode);
        if (!cancelled) startTransition(() => setUsers(Array.isArray(data) ? data : []));
      }
    })();
    void refreshUpvotedIds();
    return () => {
      cancelled = true;
    };
  }, [feedKey, mode, pageForFetch, refreshUpvotedIds]);

  const deleteItem = async (id: string) => {
    try {
      const response = await fetch(`${getApiBase()}/items/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error("Network response was not ok");
      return await response.json();
    } catch (error) {
      console.error("Fetch error:", error);
    }
  };

  const UpVote = async (id: string) => {
    const username = localStorage.getItem("username");
    try {
      const response = await fetch(`${getApiBase()}/items/upVote/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentUserName: username }),
      });
      if (!response.ok) throw new Error("Network response was not ok");
      return await response.json();
    } catch (error) {
      console.error("Fetch error:", error);
    }
  };

  const DownVote = async (id: string) => {
    const username = localStorage.getItem("username");
    try {
      const response = await fetch(`${getApiBase()}/items/downVote/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentUserName: username }),
      });
      if (!response.ok) throw new Error("Network response was not ok");
      return await response.json();
    } catch (error) {
      console.error("Fetch error:", error);
    }
  };

  const handleVote = async (id: string, isUpvote: boolean) => {
    if (!authenticated) {
      login();
    } else {
      if (isUpvote) await UpVote(id);
      else await DownVote(id);
    }
    if (mode === "main") {
      let updated = await fetchMainTop(feedKey);
      if (updated === undefined) {
        updated = await fetchTopHundredMerged(feedKey);
      }
      startTransition(() => setUsers(updated || []));
    } else {
      const updated = await fetchPage(currentPage, feedKey, mode);
      startTransition(() => setUsers(Array.isArray(updated) ? updated : []));
    }
    await refreshUpvotedIds();
  };

  const handleDelete = async (id: string) => {
    await deleteItem(id);
    if (mode === "main") {
      let updated = await fetchMainTop(feedKey);
      if (updated === undefined) {
        updated = await fetchTopHundredMerged(feedKey);
      }
      startTransition(() => setUsers(updated || []));
    } else {
      const updated = await fetchPage(currentPage, feedKey, mode);
      startTransition(() => setUsers(Array.isArray(updated) ? updated : []));
    }
    await refreshUpvotedIds();
  };

  const rankOffset = mode === "main" ? 0 : currentPage * 30;

  return (
    <div>
      {mode === "main" && PANORAMA_CREATOR_VIDEO_ID && feedKey === "crypto" ? (
        <Suspense fallback={null}>
          <PanoramaCreatorVideo videoId={PANORAMA_CREATOR_VIDEO_ID} />
        </Suspense>
      ) : null}
      <table id="container">
        <tbody>
          {users.map((user, index) => {
            const rowId = String(user._id ?? user.id ?? index);
            const rawUrl = typeof user.url === "string" ? user.url.trim() : "";
            return (
            <React.Fragment key={rowId}>
              <tr className="athing">
                <td className="title">
                  <span
                    style={{
                      color: "black",
                      display: "flex",
                      gap: "5px",
                      marginTop: "5px",
                    }}
                    className="titleline"
                  >
                    <span style={{ color: "black", minWidth: "23px" }} className="rank">
                      {index + 1 + rankOffset}.
                    </span>
                    <span style={{ fontSize: "11px", color: "black" }}>
                      <img
                        onClick={() => handleVote(rowId, true)}
                        style={{
                          cursor: "pointer",
                          marginRight: "8px",
                          visibility: upvotedSubmissionIds.has(rowId) ? "hidden" : "visible",
                        }}
                        src="/tpp.png"
                        height="18"
                        width="18"
                        alt="Upvote"
                        className="cnUpVote"
                        id={rowId}
                        loading="lazy"
                        decoding="async"
                      />
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "baseline",
                        gap: 6,
                        minWidth: 0,
                        flex: "1 1 auto",
                      }}
                    >
                      {rawUrl ? (
                        <a style={{ color: "black", minWidth: 0 }} href={rawUrl}>
                          {user.title}
                        </a>
                      ) : (
                        <Link
                          style={{ color: "black", minWidth: 0 }}
                          to={itemThreadHref(itemPathPrefix, rowId)}
                          onClick={() => {
                            localStorage.setItem("tnCommentCategory", feedKey);
                            localStorage.setItem("tnItemPathPrefix", itemPathPrefix);
                          }}
                        >
                          {user.title}
                        </Link>
                      )}
                      {mode === "main" ? (
                        <span
                          style={{ fontSize: 14, lineHeight: "18px", flexShrink: 0 }}
                          aria-hidden
                          title="Headline emoji"
                        >
                          {displayItemEmoji(user.emoji)}
                        </span>
                      ) : null}
                    </span>
                    <span className="sitebit comhead">
                      {rawUrl && stripToDomain(rawUrl) && `(${stripToDomain(rawUrl)})`}
                    </span>
                  </span>
                </td>
              </tr>
              <tr>
                <td colSpan={2}>
                  <span
                    className="subline"
                    style={{
                      marginLeft: "59px",
                      fontSize: "10px",
                      marginBottom: "50px",
                    }}
                  >
                    <span className="score">{user.points} points</span> | by{" "}
                    <a
                      className="cnUser"
                      style={{ cursor: "pointer" }}
                      href={`/user/${encodeURIComponent(String(user.author ?? ""))}`}
                      onClick={() => {
                        localStorage.setItem("SelectedUser", String(user.author ?? ""));
                      }}
                    >
                      {user.author}
                    </a>{" "}
                    <span className="age" title={user.createdAt}>
                      | {user.createdAt ? timeSince(new Date(user.createdAt)) : ""}
                    </span>{" "}
                    <a
                      className="cnComment"
                      style={{ cursor: "pointer" }}
                      href={itemThreadHref(itemPathPrefix, rowId)}
                      id={`${rowId}*`}
                      onClick={() => primeItemThreadNavigation(itemPathPrefix, feedKey, rowId)}
                    >
                      | {threadCommentCount(user)}&nbsp;comments
                    </a>{" "}
                    <SublineModerationLink
                      author={user.author}
                      onClick={() => handleDelete(rowId)}
                    />{" "}
                    <a
                      id={`${rowId}$`}
                      className="cnDownVote"
                      onClick={() => handleVote(rowId, false)}
                      style={{
                        cursor: "pointer",
                        visibility: upvotedSubmissionIds.has(rowId) ? "visible" : "hidden",
                        pointerEvents: upvotedSubmissionIds.has(rowId) ? "auto" : "none",
                      }}
                    >
                      | unvote
                    </a>
                  </span>
                </td>
              </tr>
              {(index + 1) % PANORAMA_FILM_REEL_EVERY_N_ROWS === 0 ? (
                <tr style={{ width: "100%" }}>
                  <td
                    colSpan={2}
                    style={{
                      width: "100%",
                      padding: 0,
                      overflow: "visible",
                    }}
                  >
                    <Suspense fallback={null}>
                      <PanoramaFilmReelAd />
                    </Suspense>
                  </td>
                </tr>
              ) : null}
            </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {mode !== "main" ? (
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            marginTop: "20px",
            marginLeft: "30px",
          }}
        >
          {currentPage === 0 ? (
            <></>
          ) : (
            <div
              style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
              onClick={() => setCurrentPage((p) => p - 1)}
            >
              Back
            </div>
          )}
          {users.length < 30 ? (
            <></>
          ) : (
            <div
              style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
              onClick={() => setCurrentPage((p) => p + 1)}
            >
              Next
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default CategoryItemsFeed;
