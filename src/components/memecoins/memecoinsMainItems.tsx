import { usePrivy } from "@privy-io/react-auth";
import React, { useEffect, useState } from "react";
import PanoramaFilmReelAd from "../PanoramaFilmReelAd";
import { PANORAMA_FILM_REEL_EVERY_N_ROWS } from "../../lib/panoramaFilmReelInterval";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { displayItemEmoji } from "../../lib/submitEmojis";

// Helper functions for fetching data
const API_URL = "https://topnews-api-production.up.railway.app/items/main/pages/cat";

const fetchData = async (pageNum: number) => {
  try {
    const response = await fetch(API_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageNumber: pageNum || 0, cat: resolveCategoryFeedKey("Memecoins") }),
    });

    if (!response.ok) throw new Error(`Error: ${response.status}`);
    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Fetch error:", error);
  }
};

const fetchTopHundred = async () => {
  const pageRequests = [0, 1, 2, 3].map((pageNum) => fetchData(pageNum));
  const pages = await Promise.all(pageRequests);
  return pages.flatMap((page) => page || []).slice(0, 100);
};

const deleteItem = async (id: string) => {
  const UPVOTE_URL = `https://topnews-api-production.up.railway.app/items/${id}`;
  try {
    const response = await fetch(UPVOTE_URL, {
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
  const UPVOTE_URL = `https://topnews-api-production.up.railway.app/items/upVote/${id}`;

  try {
    const response = await fetch(UPVOTE_URL, {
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
  const UPVOTE_URL = `https://topnews-api-production.up.railway.app/items/downVote/${id}`;

  try {
    const response = await fetch(UPVOTE_URL, {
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

// Define types for the API response
interface UserProtectedData {
  username: string;
  upvotedSubmissions: string[];
  // Add other fields as needed based on the API response
}

// React component
const MemecoinItems: React.FC = () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [users, setUsers] = useState<any[]>([]);
  const { login, authenticated } = usePrivy();
  async function fetchCurrentUser1(): Promise<UserProtectedData | void> {
    const username = localStorage.getItem("username");
    if (!username) {
      console.error("No username found in localStorage.");
      return;
    }

    const USER_URL = `https://topnews-api-production.up.railway.app/users/findProtected/${username}`;

    try {
      const response = await fetch(USER_URL, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        throw new Error(`Error: ${response.status}`);
      }
      if (authenticated) {
        const data: UserProtectedData = await response.json();

        // Hide vote elements that the user has already voted on
        const voteElements =
          document.querySelectorAll<HTMLElement>(".cnUpVote");
        voteElements.forEach((voteElement) => {
          if (data.upvotedSubmissions.includes(voteElement.id)) {
            voteElement.style.visibility = "hidden";

            const unvoteElement = document.getElementById(`${voteElement.id}$`);
            if (unvoteElement) {
              unvoteElement.style.visibility = "visible";
            }
          }
        });

        const unvoteElements =
          document.querySelectorAll<HTMLElement>(".cnDownVote");

        unvoteElements.forEach((unvoteElement) => {
          unvoteElement.addEventListener("click", () => {
            const itemId = unvoteElement.id.replace("$", "");

            unvoteElement.style.visibility = "hidden";

            const upVoteElement = document.getElementById(itemId);

            if (upVoteElement) {
              upVoteElement.style.visibility = "visible";
            }
          });
        });
        return data;
      }
    } catch (error) {
      console.error("Fetch error:", error);
    }
  }

  useEffect(() => {
    const loadData = async () => {
      const usersData = await fetchTopHundred();
      await fetchCurrentUser1();
      setUsers(usersData || []);
    };
    loadData();
  }, []);
  useEffect(() => {
    fetchCurrentUser1();
  }, [users, authenticated]);

  const handleVote = async (id: string, isUpvote: boolean) => {
    if (!authenticated) {
      login();
    } else {
      if (isUpvote) {
        await UpVote(id);
      } else {
        await DownVote(id);
      }
    }

    // Update users data after vote
    const updatedUsers = await fetchTopHundred();
    setUsers(updatedUsers || []);
  };

  const handleDelete = async (id: string) => {
    await deleteItem(id);
    // Update users data after deletion
    const updatedUsers = await fetchTopHundred();
    setUsers(updatedUsers || []);
  };
  const elements = document.querySelectorAll(".cnUser");
  elements.forEach((element) => {
    element.addEventListener("click", () => {
      localStorage.setItem(
        "SelectedUser",
        element.textContent ? element.textContent : ""
      );
      // console.log(element.textContent);
      window.location.href = `/user/${element.textContent}`;
    });
  });

  const commentElements = document.querySelectorAll(".cnComment");
  commentElements.forEach((commentElement) => {
    commentElement.addEventListener("click", () => {
      const itemId = commentElement.id.replace("*", "");
      localStorage.setItem("selectedItem", itemId);
      window.location.href = `/crypto/item/${itemId}`;
    });
  });

  return (
    <div>
      <table id="container">
        <tbody>
          {users.map((user, index) => (
            <React.Fragment key={user._id}>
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
                    <span
                      style={{ color: "black", minWidth: "23px" }}
                      className="rank"
                    >
                      {index + 1}.
                    </span>
                    <span style={{ fontSize: "11px", color: "black" }}>
                      <img
                        onClick={() => handleVote(user._id, true)}
                        style={{ cursor: "pointer", marginRight: "8px" }}
                        src="/tpp.png"
                        height="18"
                        alt="Upvote"
                        className="cnUpVote"
                        id={`${user._id}`}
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
                      <a style={{ color: "black", minWidth: 0 }} href={user.url}>
                        {user.title}
                      </a>
                      <span
                        style={{ fontSize: 14, lineHeight: "18px", flexShrink: 0 }}
                        aria-hidden
                        title="Headline emoji"
                      >
                        {displayItemEmoji(user.emoji)}
                      </span>
                    </span>
                    <span className="sitebit comhead">
                      {user.url &&
                        stripToDomain(user.url) &&
                        `(${stripToDomain(user.url)})`}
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
                    <a
                      className="cnComment"
                      style={{ cursor: "pointer" }}
                      id={`${user._id}*`}
                    >
                      | {user.comments?.length | 0}&nbsp;comments
                    </a>{" "}
                    <a
                      onClick={() => handleDelete(user._id)}
                      style={{ cursor: "pointer", visibility: "visible" }}
                    >
                      |{" "}
                      {user.author === localStorage.getItem("username")
                        ? "delete?"
                        : "flag?"}
                    </a>{" "}
                    <a
                      id={`${user._id}$`}
                      className="cnDownVote"
                      onClick={() => handleVote(user._id, false)}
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
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default MemecoinItems;
