import React, { useState, useEffect } from "react";
import { ThreadModerationLink } from "../ModerationAnchors";
import { usePrivy } from "@privy-io/react-auth";
import { usePopup } from "../../assets/providers/popupContext";
import RenderReplies from "./renderReplies";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { fetchItemThreadComments, voteComment } from "../../lib/commentProtocol/adapter";
import { ThreadTrustControls } from "../commentProtocol/ThreadTrustControls";
import { ThreadIntelligenceBar } from "../commentProtocol/ThreadIntelligenceBar";
import { WorldIdVerifyLink } from "../commentProtocol/WorldIdVerifyLink";
import type { ThreadFilter, ThreadSort } from "../../lib/commentProtocol/thread-options";

interface ItemSingle {
  _id: string;
  author: string;
  comment: string;
  createdAt: string;
  category: string;
  points: number;
  replies: string[];
  item: string;
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  authorReputation?: number;
  authorWallet?: string;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
}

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
const SelectedItemComments: React.FC = () => {
  const [comments, setComments] = useState<ItemSingle[]>([]);
  const [pageNumber, setPageNumber] = useState(0);
  const [threadSort, setThreadSort] = useState<ThreadSort>("reputation");
  const [threadFilter, setThreadFilter] = useState<ThreadFilter>("all");
  const { login, getAccessToken } = usePrivy();
  const { itemComments } = usePopup();
  const fetchComments = async () => {
    try {
      return await fetchItemThreadComments(undefined, undefined, undefined, {
        sort: threadSort,
        filter: threadFilter,
      });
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
      const updatedComments = await fetchComments();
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
      const usersData = await fetchComments();
      await fetchCurrentUser1();
      const list = usersData || [];
      setComments(list);
    };
    void loadData();
  }, [pageNumber, itemComments, threadSort, threadFilter]);
  useEffect(() => {
    fetchCurrentUser1();
  }, [comments]);

  return (
    <div>
      <ThreadTrustControls
        sort={threadSort}
        filter={threadFilter}
        onSortChange={setThreadSort}
        onFilterChange={setThreadFilter}
      />
      {comments[0]?.item ? (
        <ThreadIntelligenceBar
          pathPrefix={pathPrefixForCategoryKey(comments[0].category)}
          itemId={String(comments[0].item)}
        />
      ) : null}
      {comments.map((comment) => (
        <div>
          {comment ? (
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
                          id={`${comment ? comment._id : ""}`}
                          onClick={() =>
                            handleVoteComment(comment ? comment._id : "", true)
                          }
                          src="/Hacker News_files/tpp.png"
                          height="18"
                          className="cnCommentUpVote"
                        />
                      </span>
                    </a>
                    <a
                      id={`${comment ? comment._id : ""}*`}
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
                      | {comment?.points} points
                    </span>{" "}
                    <CommentTrustBadge
                      commitmentStatus={comment?.commitmentStatus}
                      verifiedOnChain={comment?.verifiedOnChain}
                      humanityTier={comment?.humanityTier}
                      onChainBatchId={comment?.onChainBatchId}
                      authorWallet={comment?.authorWallet}
                      commentId={comment?._id}
                      authorReputation={comment?.authorReputation}
                      categoryTag={comment?.categoryTag}
                      hasActiveStake={comment?.hasActiveStake}
                      commentKind={comment?.commentKind}
                    />{" "}
                    <WorldIdVerifyLink
                      wallet={comment?.authorWallet}
                      humanityTier={comment?.humanityTier}
                    />{" "}
                    <CommentTipButton commentId={comment._id} authorLabel={comment?.author ?? ""} />{" "}
                    <span id="unv_41790045"></span>
                    <span>
                      <a
                        className="cnContext"
                        style={{ cursor: "pointer" }}
                        id={`${comment?.item}%`}
                        href={itemThreadHref(
                          pathPrefixForCategoryKey(comment.category),
                          String(comment?.item ?? ""),
                        )}
                        onClick={() =>
                          primeItemThreadNavigation(
                            pathPrefixForCategoryKey(comment.category),
                            comment.category,
                            String(comment?.item ?? ""),
                          )
                        }
                      >
                        | context
                      </a>{" "}
                    </span>
                    <span id="unv_41790045"></span>
                    <ThreadModerationLink
                      author={comment?.author}
                      viewerName={currentCommentMap}
                      anchorId={`${comment?._id}[`}
                      onClick={() => handleDeleteComment(comment?._id)}
                    />{" "}
                    <a
                      style={{ visibility: "hidden", cursor: "pointer" }}
                      id={`${comment?._id}$`}
                      className="cnCommentDownVote"
                      onClick={() => handleVoteComment(comment?._id, false)}
                    >
                      | unvote
                    </a>
                  </span>
                </div>
                <br />
                <div className="comment">
                  <a>
                    <div
                      className="commtext c00"
                      style={{ marginLeft: "40px" }}
                    >
                      {comment?.comment}
                    </div>
                  </a>
                  <div style={{ marginLeft: "40px" }}>
                    <p>
                      <u>
                        <a
                          className="reply"
                          href={`${pathPrefixForCategoryKey(comment.category)}/comments/selected/${comment?._id}`}
                          id={`${comment?._id}&`}
                          rel="nofollow"
                          style={{ cursor: "pointer" }}
                          onClick={(e) => {
                            const username = localStorage.getItem("username");
                            if (!username || username === "null") {
                              e.preventDefault();
                              login();
                              return;
                            }
                            localStorage.setItem("selectedCommentIn", String(comment._id));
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
                <RenderReplies replies={comment?.replies} />
              </div>
            </div>
          ) : (
            <></>
          )}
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
        {comments?.length < 30 ? (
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

export default SelectedItemComments;
