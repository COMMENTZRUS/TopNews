import React, { useState, useEffect } from "react";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePrivy } from "@privy-io/react-auth";
import RenderReplies from "./renderReplies";
import { getApiBase } from "../../lib/apiBase";
import { resolveCategoryFeedKey } from "../../lib/categoryFeedKey";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { fetchRecentComments, voteComment, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";

interface Comment extends LegacyComment {}

// interface Reply {
//   _id: string;
//   author: string;
//   reply: string;
//   createdAt: string;
//   points: number;
//   replies: Reply[];
// }
// Define types for the API response
interface UserProtectedData {
  username: string;
  upvotedSubmissions: string[];
  // Add other fields as needed based on the API response
}

type CommentsPageProps = { categoryKey?: string; pathPrefix?: string };

const CommentsPage: React.FC<CommentsPageProps> = ({ categoryKey = "Crypto", pathPrefix }) => {
  const apiCategory = resolveCategoryFeedKey(categoryKey);
  const basePathPrefix = pathPrefix ?? pathPrefixForCategoryKey(apiCategory);
  const [comments, setComments] = useState<Comment[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const { login, getAccessToken } = usePrivy();
  const fetchComments = async (pageNum: number) => {
    try {
      return await fetchRecentComments(apiCategory, pageNum || 0);
    } catch (error) {
      console.error("Error fetching comments:", error);
      return [];
    }
  };

  async function fetchCurrentUser1(): Promise<UserProtectedData | void> {
    const username = localStorage.getItem("username");
    if (!username) {
      console.error("No username found in localStorage.");
      return;
    }

    const USER_URL = `${getApiBase()}/users/findProtected/${username}`;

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
      const voteElements =
        document.querySelectorAll<HTMLElement>(".cnCommentUpVote");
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
        document.querySelectorAll<HTMLElement>(".cnCommentDownVote");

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
  const handleDeleteComment = async (id: string) => {
    setComments((prev) => prev.filter((comment) => comment._id !== id));
  };

  const handleVoteComment = async (id: string, isUpvote: boolean) => {
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      await voteComment(id, isUpvote, token);
      const updatedComments = await fetchComments(pageNumber);
      setComments(updatedComments || []);
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

  // const fetchReplies = async (replyIds: Reply[]) => {
  //   const USER_URL = `https://topnews-api-production.up.railway.app/replies/replies/findbyIds`;

  //   try {
  //     const response = await fetch(USER_URL, {
  //       method: "POST",
  //       headers: {
  //         "Content-Type": "application/json",
  //       },
  //       body: JSON.stringify({ replies: replyIds }),
  //     });

  //     if (!response.ok) {
  //       throw new Error(`Error: ${response.status}`);
  //     }

  //     const datas: Reply[] = await response.json();
  //     return datas;
  //   } catch (error) {
  //     console.error("Fetch error:", error);
  //     return [];
  //   }
  // };

  // const renderReplies = (replies: Reply[] | undefined, depth = 0) => {
  //   // eslint-disable-next-line react-hooks/rules-of-hooks
  //   const [nestedReplies, setNestedReplies] = useState<Reply[]>([]);
  //   // eslint-disable-next-line react-hooks/rules-of-hooks
  //   const [loading, setLoading] = useState(true);

  //   // eslint-disable-next-line react-hooks/rules-of-hooks
  //   useEffect(() => {
  //     const fetchNestedReplies = async () => {
  //       if (replies && replies.length > 0) {
  //         const fetchedReplies = await fetchReplies(replies);
  //         setNestedReplies(fetchedReplies);
  //       }
  //       setLoading(false);
  //     };

  //     fetchNestedReplies();
  //   }, [replies]);

  //   const marginLeft = 10 + depth * 20;

  //   if (loading) {
  //     return <div style={{ marginLeft }}>Loading...</div>;
  //   }

  //   return (
  //     <>
  //       {nestedReplies.map((reply) => (
  //         <React.Fragment key={reply._id}>
  //           <tr className="athing" id={reply._id}>
  //             <div style={{ marginLeft: `${marginLeft}px` }}>
  //               <td className="default">
  //                 <div style={{ marginBottom: "-10px" }}>
  //                   <span className="comhead">
  //                     <button
  //                       id={`up_${reply._id}`}
  //                       onClick={() => console.log(`Upvote ${reply._id}`)}
  //                       style={{ cursor: "pointer" }}
  //                     >
  //                       Upvote
  //                     </button>
  //                     <span className="cnUser" style={{ cursor: "pointer" }}>
  //                       {reply.author || ""}
  //                     </span>
  //                     <span
  //                       className="age"
  //                       title={reply.createdAt}
  //                       style={{ pointerEvents: "none", cursor: "default" }}
  //                     >
  //                       | {new Date(reply.createdAt).toLocaleString()}
  //                     </span>
  //                     <span style={{ pointerEvents: "none", cursor: "default" }}>
  //                       | {reply.points} points
  //                     </span>
  //                   </span>
  //                 </div>
  //                 <br />
  //                 <div className="comment">
  //                   <div className="commtext c00" style={{ marginLeft: "40px" }}>
  //                     {reply.reply}
  //                   </div>
  //                 </div>
  //               </td>
  //             </div>
  //           </tr>
  //           {reply.replies && renderReplies(reply.replies, depth + 1)}
  //         </React.Fragment>
  //       ))}
  //     </>
  //   );
  // };
  const currentCommentMap = localStorage.getItem("username");

  useEffect(() => {
    const loadData = async () => {
      const usersData = await fetchComments(pageNumber);
      await fetchCurrentUser1();
      setComments(usersData || []);
    };
    loadData();
  }, [pageNumber, apiCategory]);
  useEffect(() => {
    fetchCurrentUser1();
  }, [comments]);

  return (
    <div>
      {comments.map((comment) => (
        <div>
          <td className="default">
            <div style={{ marginTop: "2px", marginBottom: "-10px" }}>
              <span className="comhead">
                <a id="up_41790045" className="clicky">
                  <span
                    style={{
                      fontSize: "10px",
                      marginRight: "4px",
                      marginLeft: "4px",
                    }}
                  >
                    <img
                      style={{ cursor: "pointer", marginRight: "8px" }}
                      id={`${comment._id}`}
                      onClick={() => handleVoteComment(comment._id, true)}
                      src="/Hacker News_files/tpp.png"
                      height="18"
                      className="cnCommentUpVote"
                    />
                  </span>
                </a>
                <a
                  className="cnUser"
                  style={{ cursor: "pointer" }}
                  href={
                    comment?.author
                      ? `/user/${encodeURIComponent(String(comment.author))}`
                      : "/user"
                  }
                  onClick={() => {
                    localStorage.setItem("SelectedUser", String(comment?.author ?? ""));
                  }}
                >
                  {comment ? comment?.author : ""}
                </a>{" "}
                <span
                  className="age"
                  title="2024-10-09T16:55:00.000000Z"
                  style={{ pointerEvents: "none", cursor: "default" }}
                >
                  <a> | {timeSince(new Date(comment?.createdAt))}</a>
                </span>{" "}
                <span style={{ pointerEvents: "none", cursor: "default" }}>
                  | {comment.points} points
                </span>{" "}
                <CommentTrustBadge
                  commitmentStatus={comment.commitmentStatus}
                  verifiedOnChain={comment.verifiedOnChain}
                  humanityTier={comment.humanityTier}
                  onChainBatchId={comment.onChainBatchId}
                  authorWallet={comment.authorWallet}
                  commentId={comment._id}
                />{" "}
                <span id="unv_41790045"></span>
                <span>
                  <a
                    className="cnContext"
                    style={{ cursor: "pointer" }}
                    id={`${comment?.item}%`}
                    href={itemThreadHref(basePathPrefix, String(comment?.item ?? ""))}
                    onClick={() =>
                      primeItemThreadNavigation(
                        basePathPrefix,
                        apiCategory,
                        String(comment?.item ?? ""),
                      )
                    }
                  >
                    | context
                  </a>{" "}
                </span>
                <span id="unv_41790045"></span>
                <ThreadModerationLink
                  author={comment.author}
                  viewerName={currentCommentMap}
                  anchorId={`${comment._id}[`}
                  onClick={() => handleDeleteComment(comment._id)}
                />{" "}
                <a
                  style={{ visibility: "hidden", cursor: "pointer" }}
                  id={`${comment._id}$`}
                  className="cnCommentDownVote"
                  onClick={() => handleVoteComment(comment._id, false)}
                >
                  | unvote
                </a>
              </span>
            </div>
            <br />
            <div className="comment">
              <a>
                <div className="commtext c00" style={{ marginLeft: "40px" }}>
                  {comment?.comment}
                </div>
              </a>
              <div style={{ marginLeft: "40px" }}>
                <p>
                  <u>
                    <a
                      className="reply"
                      id={`${comment._id}&`}
                      rel="nofollow"
                      style={{ cursor: "pointer" }}
                      href={`${basePathPrefix}/comments/selected/${comment._id}`}
                      onClick={(e) => {
                        const username = localStorage.getItem("username");
                        if (!username || username === "null") {
                          e.preventDefault();
                          login();
                          return;
                        }
                        localStorage.setItem("selectedCommentIn", comment._id);
                      }}
                    >
                      reply
                    </a>
                  </u>
                </p>
              </div>
            </div>
          </td>
          <div style={{ marginLeft: "40px", marginTop: "20px" }}>
            <RenderReplies replies={comment.replies} />
          </div>
        </div>
      ))}

      <div
        style={{
          display: "flex",
          flexDirection: "row",
          marginTop: "20px",
          marginLeft: "30px",
        }}
      >
        {pageNumber === 0 ? (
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
            onClick={() => setPageNumber((prevPage) => prevPage - 1)}
          >
            Back
          </div>
        )}
        {comments.length < 30 ? (
          <></>
        ) : (
          <div
            id="next-page"
            style={{
              // visibility: users.length < 30 ? "hidden" : "visible",
              color: "#828282",
              marginLeft: "10px",
              marginTop: "0px",
            }}
            onClick={() => setPageNumber((prevPage) => prevPage + 1)}
          >
            Next
          </div>
        )}
      </div>
    </div>
  );
};

export default CommentsPage;
