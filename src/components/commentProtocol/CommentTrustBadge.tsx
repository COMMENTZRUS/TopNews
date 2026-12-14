
export type CommentTrustProps = {
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  commitTxSignature?: string | null;
  authorWallet?: string;
  commentId?: string;
  authorReputation?: number;
  categoryTag?: string | null;
  hasActiveStake?: boolean;
  commentKind?: string;
  compact?: boolean;
};

const PASSPORT_BASE =
  import.meta.env.VITE_COMMENT_PROTOCOL_URL?.trim()?.replace(/\/$/, "") ||
  "https://commentprotocol.com";

export function CommentTrustBadge({
  commitmentStatus,
  verifiedOnChain,
  humanityTier = 0,
  onChainBatchId,
  commitTxSignature,
  authorWallet,
  commentId,
  authorReputation = 0,
  categoryTag,
  hasActiveStake,
  commentKind,
  compact = true,
}: CommentTrustProps) {
  const onChain = verifiedOnChain ?? commitmentStatus === "committed";
  const human = humanityTier >= 1;
  const isAgent = commentKind === "agent";
  const cleanCommitTx = commitTxSignature?.trim() || null;

  if (!onChain && !human && !authorWallet && authorReputation <= 0 && !hasActiveStake && !isAgent) {
    return null;
  }

  const title = [
    onChain
      ? cleanCommitTx
        ? `Committed on Solana (${cleanCommitTx.slice(0, 8)}…)`
        : "Committed on Solana"
      : null,
    "Stored on IPFS",
    human ? "Privy-verified human" : null,
    onChainBatchId ? `Batch ${onChainBatchId}` : null,
    authorReputation > 0 ? `Reputation ${authorReputation}` : null,
    categoryTag ? `Category: ${categoryTag}` : null,
    hasActiveStake ? "Reputation staked on this comment" : null,
    isAgent ? "Agent comment" : null,
    commentId
      ? `Proof: ${PASSPORT_BASE}/api/v1/comment/${encodeURIComponent(commentId)}/proof`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const solanaBadge = onChain ? (
    cleanCommitTx ? (
      <>
        <a
          href={`https://solscan.io/tx/${encodeURIComponent(cleanCommitTx)}`}
          target="_blank"
          rel="noopener noreferrer"
          title="View Solana Merkle commitment transaction on Solscan"
          style={{ color: "#828282", textDecoration: "underline" }}
          onClick={(e) => e.stopPropagation()}
        >
          <span style={{ color: "#14b87a" }}>✓</span> Solana
        </a>{" "}
      </>
    ) : (
      <>
        <span style={{ color: "#14b87a" }}>✓</span> Solana{" "}
      </>
    )
  ) : null;

  const badgeInner = (
    <>
      {solanaBadge}
      <span style={{ color: "#14b87a" }}>✓</span> IPFS
      {human && (
        <>
          {" "}
          <span style={{ color: "#14b87a" }}>✓</span> Human
        </>
      )}
      {hasActiveStake && (
        <>
          {" "}
          <span style={{ color: "#14b87a" }}>✓</span> Staked
        </>
      )}
      {isAgent && <> · agent</>}
      {categoryTag && authorReputation >= 25 ? <> · {categoryTag}</> : null}
    </>
  );

  if (compact) {
    return (
      <span className="cp-trust-badge" title={title} style={{ fontSize: "10px", color: "#828282", marginLeft: "6px", whiteSpace: "nowrap" }}>
        {badgeInner}
        {authorWallet && (
          <>
            {" "}
            <a
              href={`${PASSPORT_BASE}/passport/${encodeURIComponent(authorWallet)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="Comment Reputation Passport"
              style={{ color: "#828282", textDecoration: "underline" }}
              onClick={(e) => e.stopPropagation()}
            >
              passport
            </a>
          </>
        )}
      </span>
    );
  }

  return (
    <div className="cp-trust-badge-block" title={title} style={{ fontSize: "10px", color: "#828282" }}>
      {badgeInner}
    </div>
  );
}
