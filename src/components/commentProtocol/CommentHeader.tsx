import React from "react";
import { Link } from "react-router-dom";
import type { HandleVoteCommentOptions } from "../../hooks/useCommentVote";
import { isPrivateHeadlineBoard } from "../../lib/gatedBoard";
import type { LegacyComment } from "../../lib/commentProtocol/constants";
import { timeSince } from "../../lib/safeUrl";
import { Og69Badge } from "../Og69Badge";
import { StreakBadge } from "../StreakBadge";
import { AwardBountyButton, WinningAnswerBadge, type ItemBountyInfo } from "./BountyBadge";
import { CommentTipButton } from "./CommentTipButton";
import { CommentTrustBadge } from "./CommentTrustBadge";
import { CommenterEmojiBadges } from "./CommenterEmojiBadges";
import { HumanityVerifiedBadge } from "./HumanityVerifiedBadge";

export interface CommentHeaderProps {
  comment: LegacyComment;
  isUpvoted: boolean;
  onVote: (
    commentId: string,
    isUpvote: boolean,
    isLegacy?: boolean,
    cid?: string,
    opts?: HandleVoteCommentOptions,
  ) => void;
  voteClassVariant?: "comment" | "reply";
  authorLinkClassName?: string;
  isCollapsed?: boolean;
  hiddenCount?: number;
  onToggleCollapse?: (commentId: string) => void;
  collapseAriaLabel?: { expand: string; collapse: string };
  showTipButton?: boolean;
  isPrivateBoard?: boolean;
  bounty?: ItemBountyInfo | null;
  canAwardBounty?: boolean;
  onBountyAwarded?: (winnerCommentId: string, txSignature: string) => void;
  contextLink?: {
    to: string;
    itemId?: string;
    onClick?: () => void;
  } | null;
}

export const CommentHeader: React.FC<CommentHeaderProps> = ({
  comment,
  isUpvoted,
  onVote,
  voteClassVariant = "comment",
  authorLinkClassName = "cnUser",
  isCollapsed = false,
  hiddenCount = 1,
  onToggleCollapse,
  collapseAriaLabel,
  showTipButton = false,
  isPrivateBoard = false,
  bounty,
  canAwardBounty = false,
  onBountyAwarded,
  contextLink,
}) => {
  const upVoteClass = voteClassVariant === "reply" ? "cnReplyUpVote" : "cnCommentUpVote";
  const downVoteClass = voteClassVariant === "reply" ? "cnReplyDownVote" : "cnCommentDownVote";
  const isWinner =
    Boolean(bounty?.bountyAwardedTx) && bounty?.bountyWinnerCommentId === comment._id;
  const authorText = (comment.author ?? "").trim();
  const hasStreakPill =
    typeof comment.streakDays === "number" &&
    Number.isFinite(comment.streakDays) &&
    Math.floor(comment.streakDays) >= 2;
  const hasHumanityPill = !comment.isLegacy && Boolean(comment.humanityVerified);
  const hasOg69Pill = Boolean(comment.og69Verified);
  const canVote = !comment.isLegacy || isPrivateHeadlineBoard(comment.category);
  const voteOpts: HandleVoteCommentOptions = {
    category: comment.category,
    isReply: Boolean(comment.isReply || voteClassVariant === "reply"),
  };

  return (
    <span className="comhead">
      {!isCollapsed && canVote ? (
        <span
          style={{
            fontSize: "10px",
            marginRight: "4px",
            marginLeft: "4px",
          }}
        >
          <button
            type="button"
            aria-label={isUpvoted ? "Upvoted" : "Upvote"}
            disabled={isUpvoted}
            onClick={() =>
              void onVote(comment._id, true, comment.isLegacy, comment.cid, voteOpts)
            }
            style={{
              background: "none",
              border: "none",
              padding: 0,
              margin: 0,
              display: "inline-flex",
              alignItems: "center",
              verticalAlign: "middle",
              cursor: isUpvoted ? "default" : "pointer",
              visibility: isUpvoted ? "hidden" : "visible",
            }}
          >
            <img
              style={{
                marginRight: "8px",
              }}
              id={comment._id}
              src="/tpp.png"
              height="18"
              width="18"
              loading="lazy"
              decoding="async"
              alt=""
              aria-hidden="true"
              className={upVoteClass}
            />
          </button>
        </span>
      ) : null}
      {authorText ? (
        <Link
          id={`${comment._id}*`}
          className={authorLinkClassName}
          style={{ cursor: "pointer" }}
          to={`/user/${encodeURIComponent(authorText)}`}
          onClick={() => {
            localStorage.setItem("SelectedUser", authorText);
          }}
        >
          {authorText}
        </Link>
      ) : (
        <span className={authorLinkClassName}>anon</span>
      )}
      <Og69Badge verified={comment.og69Verified} />
      <StreakBadge days={comment.streakDays} />
      <CommenterEmojiBadges
        badges={comment.authorBadges}
        username={authorText}
        linkToProfile={false}
        excludeHumanityBadge={hasHumanityPill}
        excludeOg69Badge={hasOg69Pill}
        excludeStreakBadges={hasStreakPill}
      />{" "}
      <span
        className="age"
        title={comment.createdAt}
        style={{ pointerEvents: "none", cursor: "default" }}
      >
        | {timeSince(comment.createdAt)}
      </span>{" "}
      <span style={{ pointerEvents: "none", cursor: "default" }}>
        | {comment.points} {comment.points === 1 ? "point" : "points"}
      </span>{" "}
      {onToggleCollapse ? (
        <>
          <button
            type="button"
            onClick={() => onToggleCollapse(comment._id)}
            aria-label={
              isCollapsed
                ? collapseAriaLabel?.expand ?? "Expand comment thread"
                : collapseAriaLabel?.collapse ?? "Collapse comment thread"
            }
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
        </>
      ) : null}
      {!isCollapsed ? (
        <>
          {!comment.isLegacy ? (
            <>
              <CommentTrustBadge
                commitmentStatus={comment.commitmentStatus}
                verifiedOnChain={comment.verifiedOnChain}
                humanityTier={comment.humanityTier}
                onChainBatchId={comment.onChainBatchId}
                commitTxSignature={comment.commitTxSignature}
                arweaveTxId={comment.arweaveTxId}
                arweaveUrl={comment.arweaveUrl}
                source={comment.source}
                forceIncludeTxSig={comment.forceIncludeTxSig}
                contentAddressed={comment.contentAddressed}
                cid={comment.cid}
                localVerification={comment.localVerification}
                authorWallet={comment.signerPubkey || comment.authorWallet}
                authorOwnerWallet={comment.authorOwnerWallet}
                commentId={comment._id}
                authorReputation={comment.authorReputation}
                categoryTag={comment.categoryTag}
                hasActiveStake={comment.hasActiveStake}
                commentKind={comment.commentKind}
              />{" "}
              <HumanityVerifiedBadge verified={comment.humanityVerified} />{" "}
            </>
          ) : null}
          {showTipButton ? (
            <>
              <CommentTipButton
                commentId={comment._id}
                authorLabel={authorText}
                authorWallet={comment.signerPubkey || comment.authorWallet}
                authorOwnerWallet={comment.authorOwnerWallet}
                hasCanonicalAuthor={comment.hasCanonicalAuthor}
                isPrivateBoard={isPrivateBoard || isPrivateHeadlineBoard(comment.category)}
              />{" "}
            </>
          ) : null}
          {isWinner && bounty?.bountyAwardedTx ? (
            <WinningAnswerBadge
              amount={bounty.bountyAmount}
              mint={bounty.bountyMint}
              txSignature={bounty.bountyAwardedTx}
            />
          ) : canAwardBounty && bounty && onBountyAwarded ? (
            <AwardBountyButton
              bounty={bounty}
              commentId={comment._id}
              recipientUsername={authorText}
              onAwarded={onBountyAwarded}
            />
          ) : null}
          {contextLink ? (
            <span>
              <Link
                className="cnContext"
                style={{ cursor: "pointer" }}
                id={contextLink.itemId ? `${contextLink.itemId}%` : undefined}
                to={contextLink.to}
                onClick={contextLink.onClick}
              >
                | context
              </Link>{" "}
            </span>
          ) : null}
          {canVote ? (
            <button
              type="button"
              disabled={!isUpvoted}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                margin: 0,
                font: "inherit",
                color: "#828282",
                visibility: isUpvoted ? "visible" : "hidden",
                pointerEvents: isUpvoted ? "auto" : "none",
                cursor: isUpvoted ? "pointer" : "default",
              }}
              id={`${comment._id}$`}
              className={downVoteClass}
              onClick={() =>
                void onVote(comment._id, false, comment.isLegacy, comment.cid, voteOpts)
              }
            >
              | unvote
            </button>
          ) : null}
        </>
      ) : null}
    </span>
  );
};
