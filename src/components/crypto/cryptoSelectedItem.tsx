import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { SublineModerationLink } from "../ModerationAnchors";
import { usePopup } from "../../assets/providers/popupContext";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { itemThreadHref, primeItemThreadNavigation, threadCommentCount } from "../../lib/itemThreadPath";

// const SelectedItem = localStorage.getItem("selectedItem");

interface Item {
  _id: string;
  author: string;
  title: string;
  url: string;
  comments: string[];
  createdAt: string;
  points: number;
  replies: string[];
  item: string;
  text: string;
}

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
  if (url.includes("www.")) {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname;
    const domain = hostname.replace(/^www\./, "");
    const parts = domain.split(".");
    return parts.slice(-2).join(".");
  }
  return "";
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

    const data: UserProtectedData = await response.json();

    // Hide vote elements that the user has already voted on
    const voteElements = document.querySelectorAll<HTMLElement>(".cnUpVote");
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
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

// React component
const CryptoSelectedItem: React.FC = () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [users, setUsers] = useState<Item | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const { login, authenticated } = usePrivy();
  const { setItemComments } = usePopup();
  const { id } = useParams<{ id: string }>();
  const API_URL = `https://topnews-api-production.up.railway.app/items/${id}`;
  const fetchData = async () => {
    try {
      const response = await fetch(API_URL, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) throw new Error(`Error: ${response.status}`);
      const data = await response.json();
      return data;
    } catch (error) {
      console.error("Fetch error:", error);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      const usersData = await fetchData();
      await fetchCurrentUser1();
      setUsers(usersData || []);
      setItemComments(usersData?.comments);
    };
    loadData();
  }, [currentPage, id]);
  useEffect(() => {
    fetchCurrentUser1();
  }, [users]);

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
    const updatedUsers = await fetchData();
    setUsers(updatedUsers || []);
  };

  const handleDelete = async (id: string) => {
    await deleteItem(id);
    // Update users data after deletion
    const updatedUsers = await fetchData();
    setUsers(updatedUsers || []);
  };
  const pathPrefix =
    typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnItemPathPrefix") ?? "/crypto")
      : "/crypto";
  const feedKey = resolveCategoryFeedKey(
    typeof localStorage !== "undefined"
      ? (localStorage.getItem("tnCommentCategory") ?? "Crypto")
      : "Crypto",
  );
  /** Use item payload only — `liveCommentTally` from comments/replies fetch raced and mixed tree counts. */
  const commentDisplayCount = threadCommentCount(users ?? ({} as Item));
  const commentLabel = commentDisplayCount === 1 ? "1 comment" : `${commentDisplayCount} comments`;

  return (
    <div>
      <table id="container">
        <tbody style={{ display: "grid" }}>
          {
            <React.Fragment key={users?._id}>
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
                      {1 + currentPage * 30}.
                    </span>
                    <span style={{ fontSize: "11px", color: "black" }}>
                      <img
                        onClick={() =>
                          handleVote(users ? users?._id : "", true)
                        }
                        style={{ cursor: "pointer", marginRight: "8px" }}
                        src="/tpp.png"
                        height="18"
                        alt="Upvote"
                        className="cnUpVote"
                        id={`${users?._id}`}
                      />
                    </span>
                    <a style={{ color: "black" }} href={users?.url}>
                      {users?.title}
                    </a>
                    <span className="sitebit comhead">
                      {users?.url &&
                        stripToDomain(users?.url) &&
                        `(${stripToDomain(users?.url)})`}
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
                    <span className="score">{users?.points} points</span> | by{" "}
                    <a
                      className="cnUser"
                      style={{ cursor: "pointer" }}
                      href="/user"
                    >
                      {users?.author}
                    </a>{" "}
                    <span className="age" title={users?.createdAt}>
                      | {timeSince(new Date(users ? users?.createdAt : ""))}
                    </span>{" "}
                    <Link
                      className="cnComment"
                      style={{ cursor: "pointer" }}
                      to={itemThreadHref(pathPrefix, String(id ?? users?._id ?? ""))}
                      id={`${users?._id}*`}
                      onClick={() => primeItemThreadNavigation(pathPrefix, feedKey, String(id ?? users?._id ?? ""))}
                    >
                      | {commentLabel}
                    </Link>{" "}
                    <SublineModerationLink
                      author={users?.author}
                      onClick={() => handleDelete(users ? users?._id : "")}
                    />{" "}
                    <a
                      id={`${users?._id}$`}
                      className="cnDownVote"
                      onClick={() => handleVote(users ? users?._id : "", false)}
                      style={{ cursor: "pointer", visibility: "hidden" }}
                    >
                      | unvote
                    </a>
                  </span>
                </td>
              </tr>
              <tr
                style={{
                  marginTop: "20px",
                  marginLeft: "60px",
                }}
              >
                <span>{users?.text}</span>
              </tr>
            </React.Fragment>
          }
        </tbody>
      </table>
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
            id="back-page"
            style={{
              // visibility:  "hidden" : "visible",
              color: "#828282",
              marginLeft: "10px",
              marginTop: "0px",
            }}
            onClick={() => setCurrentPage((prevPage) => prevPage - 1)}
          >
            Back
          </div>
        )}
      </div>
    </div>
  );
};

export default CryptoSelectedItem;
