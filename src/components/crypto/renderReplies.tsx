import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { ThreadModerationLink } from "../ModerationAnchors";
import {
  fetchSingleComment,
  voteComment,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { timeSince } from "../../lib/safeUrl";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";

interface Reply {
  _id: string;
  author: string;
  createdAt: string;
  points: number;
  reply: string;
  commentId: string;
  category?: string;
  replies?: string[];
  replyNodes?: LegacyComment[];
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  authorWallet?: string;
}

function toReply(c: LegacyComment): Reply {
  return {
    _id: c._id,
    author: c.author,
    createdAt: c.createdAt,
    points: c.points,
    reply: c.comment,
    commentId: c._id,
    category: c.category,
    replies: c.replies,
    replyNodes: c.replyNodes,
    commitmentStatus: c.commitmentStatus,
    verifiedOnChain: c.verifiedOnChain,
    humanityTier: c.humanityTier,
    onChainBatchId: c.onChainBatchId,
    authorWallet: c.authorWallet,
  };
}

const fetchReplies = async (replyIds: string[]): Promise<Reply[]> => {
  try {
    const rows = await Promise.all(replyIds.map((id) => fetchSingleComment(id)));
    return rows
      .filter((c): c is NonNullable<typeof c> => c != null)
      .map(toReply);
  } catch (error) {
    console.error("Fetch error:", error);
    return [];
  }
};

interface RenderRepliesProps {
  replies?: string[];
  /** Pre-fetched nested replies from `fetchThread` — eliminates N+1 HTTP waterfall. */
  replyNodes?: LegacyComment[];
  pathPrefix?: string;
  depth?: number;
}

const RenderReplies: React.FC<RenderRepliesProps> = ({
  replies,
  replyNodes,
  pathPrefix,
  depth = 0,
}) => {
  const hasPreloaded = Array.isArray(replyNodes);
  const [nestedReplies, setNestedReplies] = useState<Reply[]>(() =>
    hasPreloaded ? replyNodes.map(toReply) : [],
  );
  const [loading, setLoading] = useState<boolean>(() => !hasPreloaded && Boolean(replies?.length));
  const { login, getAccessToken } = usePrivy();
  const { username } = useViewerSession();

  useEffect(() => {
    if (Array.isArray(replyNodes)) {
      setNestedReplies(replyNodes.map(toReply));
      setLoading(false);
      return;
    }

    let cancelled = false;
    const fetchNestedReplies = async () => {
      if (replies && replies.length > 0) {
        setLoading(true);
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
  }, [replies, replyNodes]);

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
      // Optimistic point update
      setNestedReplies((prev) =>
        prev.map((r) =>
          r._id === id ? { ...r, points: r.points + (isUpvote ? 1 : -1) } : r,
        ),
      );
      await voteComment(id, isUpvote, token);
    } catch (error) {
      console.error("Error voting on comment:", error);
    }
  };

  const marginLeft = 10 + depth * 20;

  if (loading) {
    return <div style={{ marginLeft }}>Loading...</div>;
  }

  if (nestedReplies.length === 0) {
    return null;
  }

  return (
    <>
      {nestedReplies.map((reply) => {
        const replyPrefix =
          pathPrefix ?? pathPrefixForCategoryKey(reply.category ?? "Crypto");
        return (
          <div key={reply._id} className="athing" id={reply._id} style={{ marginLeft: `${marginLeft}px` }}>
            <div className="default">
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
                      id={reply._id}
                      onClick={() => void handleVoteComment(reply._id, true)}
                      src="/tpp.png"
                      height="18"
                      width="18"
                      loading="lazy"
                      decoding="async"
                      alt="Upvote"
                      className="cnReplyUpVote"
                    />
                  </span>
                  <span className="cnUser" style={{ cursor: "pointer" }}>
                    <Link
                      to={`/user/${encodeURIComponent(reply.author || "")}`}
                      onClick={() => {
                        localStorage.setItem("SelectedUser", reply.author || "");
                      }}
                    >
                      {reply.author || ""}
                    </Link>
                  </span>{" "}
                  <span
                    className="age"
                    title={reply.createdAt}
                    style={{ pointerEvents: "none", cursor: "default" }}
                  >
                    | {timeSince(reply.createdAt)}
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
                    viewerName={username}
                    anchorId={`${reply._id}[`}
                    onClick={() => void handleDeleteComment(reply._id)}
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
                      <Link
                        id={`${reply._id}&`}
                        rel="nofollow"
                        to={`${replyPrefix}/comments/reply/${reply._id}`}
                        style={{ cursor: "pointer" }}
                      >
                        reply
                      </Link>
                    </u>
                  </p>
                </div>
              </div>
            </div>
            {(reply.replyNodes?.length || reply.replies?.length) ? (
              <div style={{ marginTop: "8px" }}>
                <RenderReplies
                  replies={reply.replies}
                  replyNodes={reply.replyNodes}
                  pathPrefix={replyPrefix}
                  depth={depth + 1}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
};

export default RenderReplies;
