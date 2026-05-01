import { usePrivy } from "@privy-io/react-auth";
import React, { useEffect, useState } from "react";
import PanoramaFilmReelAd from "../PanoramaFilmReelAd";
import { PANORAMA_FILM_REEL_EVERY_N_ROWS } from "../../lib/panoramaFilmReelInterval";
import { getApiBase } from "../../lib/apiBase";
import { itemThreadHref } from "../../lib/itemThreadPath";
import { displayItemEmoji } from "../../lib/submitEmojis";

export type CategoryItemsListMode = "main" | "newest" | "ask" | "show";

const ENDPOINTS: Record<CategoryItemsListMode, string> = {
  main: "items/main/pages/cat",
  newest: "items/newest/pages/cat",
  ask: "items/ask/pages/cat",
  show: "items/show/pages/cat",
};

type Props = { categoryKey: string; mode: CategoryItemsListMode; pathPrefix: string };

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
): Promise<unknown[] | undefined> {
  const base = getApiBase();
  try {
    const response = await fetch(`${base}/${ENDPOINTS[mode]}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageNumber: pageNum || 0, cat: categoryKey }),
    });
    if (!response.ok) throw new Error(`Error: ${response.status}`);
    return (await response.json()) as unknown[];
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

async function fetchTopHundred(categoryKey: string) {
  const pageRequests = [0, 1, 2, 3].map((pageNum) => fetchPage(pageNum, categoryKey, "main"));
  const pages = await Promise.all(pageRequests);
  return pages.flatMap((page) => page || []).slice(0, 100);
}

const CategoryItemsFeed: React.FC<Props> = ({ categoryKey, mode, pathPrefix }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [users, setUsers] = useState<any[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const { login, authenticated } = usePrivy();

  async function fetchCurrentUser1(): Promise<UserProtectedData | void> {
    const username = localStorage.getItem("username");
    if (!username) return;

    const USER_URL = `${getApiBase()}/users/findProtected/${username}`;
    try {
      const response = await fetch(USER_URL, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error(`Error: ${response.status}`);
      if (authenticated) {
        const data: UserProtectedData = await response.json();
        const voteElements = document.querySelectorAll<HTMLElement>(".cnUpVote");
        voteElements.forEach((voteElement) => {
          if (data.upvotedSubmissions.includes(voteElement.id)) {
            voteElement.style.visibility = "hidden";
            const unvoteElement = document.getElementById(`${voteElement.id}$`);
            if (unvoteElement) unvoteElement.style.visibility = "visible";
          }
        });
        const unvoteElements = document.querySelectorAll<HTMLElement>(".cnDownVote");
        unvoteElements.forEach((unvoteElement) => {
          unvoteElement.addEventListener("click", () => {
            const itemId = unvoteElement.id.replace("$", "");
            unvoteElement.style.visibility = "hidden";
            const upVoteElement = document.getElementById(itemId);
            if (upVoteElement) upVoteElement.style.visibility = "visible";
          });
        });
        return data;
      }
    } catch (error) {
      console.error("Fetch error:", error);
    }
  }

  useEffect(() => {
    setCurrentPage(0);
  }, [categoryKey, mode]);

  const pageForFetch = mode === "main" ? 0 : currentPage;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (mode === "main") {
        const data = await fetchTopHundred(categoryKey);
        if (!cancelled) setUsers(data || []);
      } else {
        const data = await fetchPage(pageForFetch, categoryKey, mode);
        if (!cancelled) setUsers((data as any[]) || []);
      }
      await fetchCurrentUser1();
    })();
    return () => {
      cancelled = true;
    };
  }, [categoryKey, mode, pageForFetch]);

  useEffect(() => {
    fetchCurrentUser1();
  }, [users, authenticated]);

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
      const updated = await fetchTopHundred(categoryKey);
      setUsers(updated || []);
    } else {
      const updated = await fetchPage(currentPage, categoryKey, mode);
      setUsers((updated as any[]) || []);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteItem(id);
    if (mode === "main") {
      const updated = await fetchTopHundred(categoryKey);
      setUsers(updated || []);
    } else {
      const updated = await fetchPage(currentPage, categoryKey, mode);
      setUsers((updated as any[]) || []);
    }
  };

  const elements = document.querySelectorAll(".cnUser");
  elements.forEach((element) => {
    element.addEventListener("click", () => {
      localStorage.setItem("SelectedUser", element.textContent ? element.textContent : "");
      window.location.href = `/user/${element.textContent}`;
    });
  });

  const commentElements = document.querySelectorAll(".cnComment");
  commentElements.forEach((commentElement) => {
    commentElement.addEventListener("click", () => {
      const itemId = commentElement.id.replace("*", "");
      localStorage.setItem("selectedItem", itemId);
      localStorage.setItem("tnCommentCategory", categoryKey);
      localStorage.setItem("tnItemPathPrefix", pathPrefix);
      window.location.href = itemThreadHref(pathPrefix, itemId);
    });
  });

  const rankOffset = mode === "main" ? 0 : currentPage * 30;

  return (
    <div>
      <table id="container">
        <tbody>
          {users.map((user, index) => {
            const rowId = String(user._id ?? user.id ?? index);
            const rawUrl = typeof user.url === "string" ? user.url.trim() : "";
            const titleHref = rawUrl ? rawUrl : itemThreadHref(pathPrefix, rowId);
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
                        style={{ cursor: "pointer", marginRight: "8px" }}
                        src="/tpp.png"
                        height="18"
                        alt="Upvote"
                        className="cnUpVote"
                        id={rowId}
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
                      <a
                        style={{ color: "black", minWidth: 0 }}
                        href={titleHref}
                        onClick={() => {
                          if (!rawUrl) {
                            localStorage.setItem("tnCommentCategory", categoryKey);
                            localStorage.setItem("tnItemPathPrefix", pathPrefix);
                          }
                        }}
                      >
                        {user.title}
                      </a>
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
                    <a className="cnUser" style={{ cursor: "pointer" }}>
                      {user.author}
                    </a>{" "}
                    <span className="age" title={user.createdAt}>
                      | {timeSince(new Date(user.createdAt))}
                    </span>{" "}
                    <a className="cnComment" style={{ cursor: "pointer" }} id={`${rowId}*`}>
                      | {user.comments?.length | 0}&nbsp;comments
                    </a>{" "}
                    <a
                      onClick={() => handleDelete(rowId)}
                      style={{ cursor: "pointer", visibility: "visible" }}
                    >
                      |{" "}
                      {user.author === localStorage.getItem("username") ? "delete?" : "flag?"}
                    </a>{" "}
                    <a
                      id={`${rowId}$`}
                      className="cnDownVote"
                      onClick={() => handleVote(rowId, false)}
                      style={{ cursor: "pointer", visibility: "hidden" }}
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
                    <PanoramaFilmReelAd />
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
