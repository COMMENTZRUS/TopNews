
export type CommentTrustProps = {
  commitmentStatus?: string;
  verifiedOnChain?: boolean;
  humanityTier?: number;
  onChainBatchId?: string | null;
  compact?: boolean;
};

export function CommentTrustBadge({
  commitmentStatus,
  verifiedOnChain,
  humanityTier = 0,
  onChainBatchId,
  compact = true,
}: CommentTrustProps) {
  const onChain = verifiedOnChain ?? commitmentStatus === "committed";
  const human = humanityTier >= 1;

  if (!onChain && !human) return null;

  const parts: string[] = [];
  if (onChain) parts.push("Solana");
  parts.push("IPFS");
  if (human) parts.push("Verified");

  const title = [
    onChain ? "Committed on Solana" : null,
    "Stored on IPFS",
    human ? "Privy-verified human" : null,
    onChainBatchId ? `Batch ${onChainBatchId}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (compact) {
    return (
      <span
        className="cp-trust-badge"
        title={title}
        style={{
          fontSize: "10px",
          color: "#828282",
          marginLeft: "6px",
          whiteSpace: "nowrap",
        }}
      >
        {onChain && <span style={{ color: "#14b87a" }}>✓</span>}
        {onChain && " Solana "}
        <span style={{ color: "#14b87a" }}>✓</span> IPFS
        {human && (
          <>
            {" "}
            <span style={{ color: "#14b87a" }}>✓</span> Human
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
    </div>
  );
}
