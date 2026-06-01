import { usePrivy } from "@privy-io/react-auth";
import { ThreadModerationLink } from "../ModerationAnchors";
import React, { useState, useEffect } from "react";
import { fetchSingleComment, voteComment } from "../../lib/commentProtocol/adapter";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";
interface Reply {
  _id: string;
  author: string;
  createdAt: string;
  points: number;
  reply: string;
  commentId: string;
  replies?: string[];
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  authorWallet?: string;
}

const fetchReplies = async (replyIds: string[]) => {
  try {
    const rows = await Promise.all(replyIds.map((id) => fetchSingleComment(id)));
    return rows
      .filter((c): c is NonNullable<typeof c> => c != null)
      .map((c) => ({
        _id: c._id,
        author: c.author,
        createdAt: c.createdAt,
        points: c.points,
        reply: c.comment,
        commentId: c._id,
        replies: c.replies,
        commitmentStatus: c.commitmentStatus,
        verifiedOnChain: c.verifiedOnChain,
        humanityTier: c.humanityTier,
        onChainBatchId: c.onChainBatchId,
        authorWallet: c.authorWallet,
      }));
  } catch (error) {
    console.error("Fetch error:", error);
    return [];
  }
};
const elements = document.querySelectorAll(".cnUser");
elements.forEach((element) => {
  element.addEventListener("click", () => {
    window.location.href = `/user/${element.textContent}`;
  });
});

interface RenderRepliesProps {
  replies?: string[]; // Array of reply IDs
  depth?: number; // For nested replies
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

const RenderReplies: React.FC<RenderRepliesProps> = ({
  replies,
  depth = 0,
}) => {
  const [nestedReplies, setNestedReplies] = useState<Reply[]>([]);
  const [loading, setLoading] = useState(true);
  const voteElements = document.querySelectorAll(".cnReplyUpVote");
  const { login, getAccessToken } = usePrivy();
  voteElements.forEach((voteElement) => {
    voteElement.addEventListener("click", () => {
      const username = localStorage.getItem("username");
      if (!username || username === "null") {
        login();
      }
    });
  });
  // useEffect(() => {
  //   fetchCurrentUser1();
  // }, [comments]);

  useEffect(() => {
    let cancelled = false;
    const fetchNestedReplies = async () => {
      if (replies && replies.length > 0) {
        const fetchedReplies = await fetchReplies(replies);
        if (cancelled) return;
        setNestedReplies(fetchedReplies);
      } else {
        if (!cancelled) setNestedReplies([]);
      }
      if (!cancelled) setLoading(false);
    };

    void fetchNestedReplies();
    return () => {
      cancelled = true;
    };
  }, [replies]);
  const handleDeleteComment = async (id: string) => {
    setNestedReplies((prev) => prev.filter((r) => r._id !== id));
  };

  const handleVoteComment = async (id: string, isUpvote: boolean) => {
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      await voteComment(id, isUpvote, token);
      if (replies && replies.length > 0) {
        const fetchedReplies = await fetchReplies(replies);
        setNestedReplies(fetchedReplies);
      }
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

  
  const marginLeft = 10 + depth * 20;

  if (loading) {
    return <div style={{ marginLeft }}>Loading...</div>;
  }
  const currentCommentMap = localStorage.getItem("username");
  return (
    <>
      {nestedReplies.map((reply) => (
        <React.Fragment key={reply._id}>
          <tr className="athing" id={reply._id}>
            <div style={{ marginLeft: `${marginLeft}px` }}>
              <td className="default">
                <div style={{ marginBottom: "-10px" }}>
                  <span className="comhead">
                    <span
                      style={{
                        fontSize: "10px",
                        marginRight: "4px",
                        marginLeft: "4px",
                      }}
                    >
                      <img
                        style={{ cursor: "pointer", marginRight: "8px" }}
                        id={`${reply._id}`}
                          onClick={() => handleVoteComment(reply._id, true)}
                        src="/Hacker News_files/tpp.png"
                        height="18"
                        className="cnReplyUpVote"
                      />
                    </span>
                    <span className="cnUser" style={{ cursor: "pointer" }}>
                      <a href={`/user/${reply.author || ""}`}>

                      {reply.author || ""}
                      </a>
                    </span>{" "}
                    <span
                      className="age"
                      title={reply.createdAt}
                      style={{ pointerEvents: "none", cursor: "default" }}
                    >
                      | {timeSince(new Date(reply?.createdAt))}
                    </span>{" "}
                    <span style={{ pointerEvents: "none", cursor: "default" }}>
                      | {reply.points} points
                    </span>{" "}
                    <CommentTrustBadge
                      commitmentStatus={reply.commitmentStatus}
                      verifiedOnChain={reply.verifiedOnChain}
                      humanityTier={reply.humanityTier}
                      onChainBatchId={reply.onChainBatchId}
                      authorWallet={reply.authorWallet}
                      commentId={reply._id}
                    />{" "}
                    <CommentTipButton commentId={reply._id} authorLabel={reply.author} />{" "}
                    <ThreadModerationLink
                      author={reply.author}
                      viewerName={currentCommentMap}
                      anchorId={`${reply._id}[`}
                      onClick={() => handleDeleteComment(reply._id)}
                    />{" "}
                  </span>
                </div>
                <br />
                <div className="comment">
                  <div className="commtext c00" style={{ marginLeft: "40px" }}>
                    {reply.reply}
                  </div>
                  <div style={{ marginLeft: "40px" }}>
                    <p>
                      <u>
                        <a
                        //   className="reply"
                          id={`${reply._id}&`}
                          rel="nofollow"
                          href={`/crypto/comments/reply/${reply._id}`}
                          style={{ cursor: "pointer" }}
                        >
                          reply
                        </a>
                      </u>
                    </p>
                  </div>
                </div>
              </td>
            </div>
          </tr>
          {reply.replies && (
            <>
            <br />
            <RenderReplies replies={reply.replies} depth={depth + 1} />
          </>
          )}

        </React.Fragment>
      ))}
    </>
  );
};

export default RenderReplies;
