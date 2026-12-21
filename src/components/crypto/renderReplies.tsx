import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { useCommentVote } from "../../hooks/useCommentVote";
import {
  fetchLegacyRepliesByIds,
  fetchSingleComment,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { timeSince } from "../../lib/safeUrl";
import { CommentTrustBadge } from "../commentProtocol/CommentTrustBadge";
import { CommenterEmojiBadges } from "../commentProtocol/CommenterEmojiBadges";
import { HumanityVerifiedBadge } from "../commentProtocol/HumanityVerifiedBadge";
import type {
  CommentSource,
  EarnedEmojiBadge,
  LocalVerificationResult,
} from "../../lib/commentProtocol/constants";
import { CommentTipButton } from "../commentProtocol/CommentTipButton";
import { InlineReplyBox } from "../commentProtocol/InlineReplyBox";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import {
  AwardBountyButton,
  WinningAnswerBadge,
  type ItemBountyInfo,
} from "../commentProtocol/BountyBadge";

interface Reply {
  _id: string;
  author: string;
  createdAt: string;
  points: number;
  reply: string;
  commentId: string;
  item?: string;
  category?: string;
  replies?: string[];
  replyNodes?: LegacyComment[];
  cid?: string;
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  commitTxSignature?: string | null;
  arweaveTxId?: string | null;
  arweaveUrl?: string | null;
  source?: CommentSource;
  forceIncludeTxSig?: string | null;
  contentAddressed?: boolean;
  localVerification?: LocalVerificationResult;
  authorWallet?: string;
  og69Verified?: boolean;
  humanityVerified?: boolean;
  authorBadges?: EarnedEmojiBadge[];
  streakDays?: number;
  isLegacy?: boolean;
}

function toReply(c: LegacyComment): Reply {
  return {
    _id: c._id,
    author: c.author,
    createdAt: c.createdAt,
    points: c.points,
    reply: c.comment,
    commentId: c._id,
    item: c.item,
    category: c.category,
    replies: c.replies,
    replyNodes: c.replyNodes,
    cid: c.cid,
    commitmentStatus: c.commitmentStatus,
    verifiedOnChain: c.verifiedOnChain,
    humanityTier: c.humanityTier,
    onChainBatchId: c.onChainBatchId,
    commitTxSignature: c.commitTxSignature,
    arweaveTxId: c.arweaveTxId,
    arweaveUrl: c.arweaveUrl,
    source: c.source,
    forceIncludeTxSig: c.forceIncludeTxSig,
    contentAddressed: c.contentAddressed,
    localVerification: c.localVerification,
    authorWallet: c.authorWallet,
    og69Verified: c.og69Verified,
    humanityVerified: c.humanityVerified,
    authorBadges: c.authorBadges,
    streakDays: c.streakDays,
    isLegacy: c.isLegacy,
  };
}

function countSubtreeReplies(reply: Reply): number {
  if (reply.replyNodes?.length) {
    return reply.replyNodes.reduce(
      (sum, child) => sum + 1 + countSubtreeReplies(toReply(child)),
      0,
    );
  }
  return reply.replies?.length ?? 0;
}

const fetchReplies = async (
  replyIds: string[],
  itemId?: string,
  accessToken?: string | null,
): Promise<Reply[]> => {
  try {
    const protocolRows = await Promise.all(
      replyIds.map((id) => fetchSingleComment(id, { itemId, accessToken, isReply: true })),
    );
    const foundById = new Map<string, LegacyComment>();
    for (const row of protocolRows) {
      if (row) foundById.set(row._id, row);
    }
    const missingIds = replyIds.filter((id) => !foundById.has(id));
    if (missingIds.length > 0) {
      const legacyRows = await fetchLegacyRepliesByIds(missingIds, undefined, itemId, accessToken);
      for (const row of legacyRows) {
        foundById.set(row._id, row);
      }
    }
    return replyIds
      .map((id) => foundById.get(id))
      .filter((c): c is LegacyComment => Boolean(c))
      .map(toReply);
  } catch (error) {
    console.error("Fetch error:", error);
    return [];
  }
};

interface RenderRepliesProps {
  replies?: string[];
  replyNodes?: LegacyComment[];
  pathPrefix?: string;
  itemId?: string;
  depth?: number;
  bounty?: ItemBountyInfo | null;
  onReplyPosted?: () => void;
  onBountyAwarded?: (winnerCommentId: string, txSignature: string) => void;
}

const RenderReplies: React.FC<RenderRepliesProps> = ({
  replies,
  replyNodes,
  pathPrefix,
  itemId,
  depth = 0,
  bounty,
  onReplyPosted,
  onBountyAwarded,
}) => {
  const hasPreloaded = Array.isArray(replyNodes);
  const [nestedReplies, setNestedReplies] = useState<Reply[]>(() =>
    hasPreloaded ? replyNodes.map(toReply) : [],
  );
  const [loading, setLoading] = useState<boolean>(() => !hasPreloaded && Boolean(replies?.length));
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const { authenticated, getAccessToken } = usePrivy();
  const { username, upvotedSubmissionIds } = useViewerSession();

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
        const token = authenticated ? await getAccessToken() : null;
        const fetchedReplies = await fetchReplies(replies, itemId, token);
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
  }, [replies, replyNodes, itemId, authenticated, getAccessToken]);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const adjustPoints = useCallback((id: string, delta: number) => {
    setNestedReplies((prev) =>
      prev.map((r) => (r._id === id ? { ...r, points: r.points + delta } : r)),
    );
  }, []);

  const { handleVoteComment } = useCommentVote({ onAdjustPoints: adjustPoints });

  const marginLeft = 10 + depth * 20;

  if (loading) {
    return <div style={{ marginLeft }}>Loading...</div>;
  }

  if (nestedReplies.length === 0) {
    return null;
  }

  const canAwardBounty =
    Boolean(bounty) &&
    !bounty?.bountyAwardedTx &&
    Boolean(username) &&
    bounty?.itemAuthor === username;

  return (
    <>
      {nestedReplies.map((reply) => {
        const replyPrefix =
          pathPrefix ?? pathPrefixForCategoryKey(reply.category ?? "Crypto");
        const resolvedItemId = itemId || reply.item || localStorage.getItem("selectedItem") || "";
        const isCollapsed = collapsedIds.has(reply._id);
        const isUpvoted = !reply.isLegacy && upvotedSubmissionIds.has(reply._id);
        const hiddenCount = 1 + countSubtreeReplies(reply);
        const isWinner =
          Boolean(bounty?.bountyAwardedTx) &&
          bounty?.bountyWinnerCommentId === reply._id;

        return (
          <div
            key={reply._id}
            className="athing"
            id={`reply-${reply._id}`}
            style={{
              marginLeft: `${marginLeft}px`,
              marginBottom: "8px",
            }}
          >
            <div className="default">
              <div style={{ marginBottom: isCollapsed ? "2px" : "-10px" }}>
                <span className="comhead">
                  {!isCollapsed && !reply.isLegacy ? (
                    <span
                      style={{
                        fontSize: "10px",
                        marginRight: "4px",
                        marginLeft: "4px",
                      }}
                    >
                      <img
                        style={{
                          cursor: "pointer",
                          marginRight: "8px",
                          visibility: isUpvoted ? "hidden" : "visible",
                        }}
                        id={reply._id}
                        onClick={() =>
                          void handleVoteComment(reply._id, true, reply.isLegacy, reply.cid)
                        }
                        src="/tpp.png"
                        height="18"
                        width="18"
                        loading="lazy"
                        decoding="async"
                        alt="Upvote"
                        className="cnReplyUpVote"
                      />
                    </span>
                  ) : null}
                  {reply.author ? (
                    <Link
                      className="cnUser"
                      style={{ cursor: "pointer" }}
                      to={`/user/${encodeURIComponent(reply.author)}`}
                      onClick={() => {
                        localStorage.setItem("SelectedUser", reply.author);
                      }}
                    >
                      {reply.author}
                    </Link>
                  ) : (
                    <span className="cnUser">anon</span>
                  )}
                  <Og69Badge verified={reply.og69Verified} />
                  <StreakBadge days={reply.streakDays} />
                  <CommenterEmojiBadges badges={reply.authorBadges} username={reply.author} />{" "}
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
                  <button
                    type="button"
                    onClick={() => toggleCollapse(reply._id)}
                    aria-label={isCollapsed ? "Expand reply thread" : "Collapse reply thread"}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#828282",
                      cursor: "pointer",
                      fontSize: "10px",
                      padding: "0 3px",
                      fontFamily: "inherit",
                    }}
                  >
                    {isCollapsed ? `[+${hiddenCount} more]` : "[-]"}
                  </button>{" "}
                  {!isCollapsed ? (
                    <>
                      {!reply.isLegacy ? (
                        <>
                          <CommentTrustBadge
                            commitmentStatus={reply.commitmentStatus}
                            verifiedOnChain={reply.verifiedOnChain}
                            humanityTier={reply.humanityTier}
                            onChainBatchId={reply.onChainBatchId}
                            commitTxSignature={reply.commitTxSignature}
                            arweaveTxId={reply.arweaveTxId}
                            arweaveUrl={reply.arweaveUrl}
                            source={reply.source}
                            forceIncludeTxSig={reply.forceIncludeTxSig}
                            contentAddressed={reply.contentAddressed}
                            localVerification={reply.localVerification}
                            authorWallet={reply.authorWallet}
                            commentId={reply._id}
                          />
                          <HumanityVerifiedBadge verified={reply.humanityVerified} />
                        </>
                      ) : null}{" "}
                      <CommentTipButton commentId={reply._id} authorLabel={reply.author} />{" "}
                      {isWinner && bounty?.bountyAwardedTx ? (
                        <WinningAnswerBadge
                          amount={bounty.bountyAmount}
                          mint={bounty.bountyMint}
                          txSignature={bounty.bountyAwardedTx}
                        />
                      ) : canAwardBounty && bounty && onBountyAwarded ? (
                        <AwardBountyButton
                          bounty={bounty}
                          commentId={reply._id}
                          recipientUsername={reply.author}
                          onAwarded={onBountyAwarded}
                        />
                      ) : null}
                      {!reply.isLegacy ? (
                        <a
                          style={{
                            visibility: isUpvoted ? "visible" : "hidden",
                            pointerEvents: isUpvoted ? "auto" : "none",
                            cursor: "pointer",
                          }}
                          id={`${reply._id}$`}
                          className="cnReplyDownVote"
                          onClick={() =>
                            void handleVoteComment(reply._id, false, reply.isLegacy, reply.cid)
                          }
                        >
                          | unvote
                        </a>
                      ) : null}
                    </>
                  ) : null}
                </span>
              </div>
              {!isCollapsed ? (
                <>
                  <br />
                  <div className="comment">
                    <div className="commtext c00" style={{ marginLeft: "40px" }}>
                      {reply.reply}
                    </div>
                    <div style={{ marginLeft: "40px" }}>
                      <p>
                        <u>
                          <a
                            id={`${reply._id}&`}
                            rel="nofollow"
                            href={`${replyPrefix}/comments/reply/${encodeURIComponent(reply._id)}`}
                            style={{ cursor: "pointer" }}
                            onClick={(e) => {
                              e.preventDefault();
                              setReplyingToId((cur) => (cur === reply._id ? null : reply._id));
                            }}
                          >
                            {replyingToId === reply._id ? "close reply" : "reply"}
                          </a>
                        </u>
                      </p>
                      {replyingToId === reply._id ? (
                        <InlineReplyBox
                          parentId={reply.isLegacy ? null : reply._id}
                          parentAuthor={reply.author}
                          parentAuthorWallet={reply.authorWallet}
                          itemId={resolvedItemId}
                          pathPrefix={replyPrefix}
                          onCancel={() => setReplyingToId(null)}
                          onSuccess={() => {
                            setReplyingToId(null);
                            onReplyPosted?.();
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
            {!isCollapsed && (reply.replyNodes?.length || reply.replies?.length) ? (
              <div style={{ marginTop: "8px" }}>
                <RenderReplies
                  replies={reply.replies}
                  replyNodes={reply.replyNodes}
                  pathPrefix={replyPrefix}
                  itemId={resolvedItemId}
                  depth={depth + 1}
                  bounty={bounty}
                  onReplyPosted={onReplyPosted}
                  onBountyAwarded={onBountyAwarded}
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
