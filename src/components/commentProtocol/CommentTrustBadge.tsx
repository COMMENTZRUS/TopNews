
const PASSPORT_BASE =
  import.meta.env.VITE_COMMENT_PROTOCOL_URL?.trim()?.replace(/\/$/, "") ||
  "https://commentprotocol.com";

export type CommentTrustProps = {
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  authorWallet?: string;
  commentId?: string;
  compact?: boolean;
};

export function CommentTrustBadge({
  commitmentStatus,
  verifiedOnChain,
  humanityTier = 0,
  onChainBatchId,
  authorWallet,
  commentId,
  compact = true,
}: CommentTrustProps) {
  const onChain = verifiedOnChain ?? commitmentStatus === "committed";
  const human = humanityTier >= 1;

  if (!onChain && !human && !authorWallet) return null;

  const parts: string[] = [];
  if (onChain) parts.push("Solana");
  parts.push("IPFS");
  if (human) parts.push("Verified");

  const title = [
    onChain ? "Committed on Solana" : null,
    "Stored on IPFS",
    human ? "Privy-verified human" : null,
    onChainBatchId ? `Batch ${onChainBatchId}` : null,
    commentId ? `Proof: ${PASSPORT_BASE}/api/v1/comment/${commentId}/proof` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const badgeInner = (
    <>
      {onChain && <span style={{ color: "#14b87a" }}>✓</span>}
      {onChain && " Solana "}
      <span style={{ color: "#14b87a" }}>✓</span> IPFS
      {human && (
        <>
          {" "}
          <span style={{ color: "#14b87a" }}>✓</span> Human
        </>
      )}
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
              href={`${PASSPORT_BASE}/passport/${authorWallet}`}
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
      {parts.map((p) => (
        <span key={p} style={{ marginRight: "8px" }}>
          <span style={{ color: "#14b87a" }}>✓</span> {p}
        </span>
      ))}
      {authorWallet && (
        <a
          href={`${PASSPORT_BASE}/passport/${authorWallet}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#828282" }}
        >
          passport
        </a>
      )}
    </div>
  );
}
