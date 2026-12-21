
import {
  safeArweaveUrl,
  type CommentSource,
  type LocalVerificationResult,
} from "../../lib/commentProtocol/constants";

export type CommentTrustProps = {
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
  arweaveTxId,
  arweaveUrl,
  source,
  forceIncludeTxSig,
  contentAddressed,
  localVerification,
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
  const cleanForceTx = forceIncludeTxSig?.trim() || null;
  const isForceIncluded = source === "solana_force_include" || Boolean(cleanForceTx);
  const resolvedArweaveUrl = safeArweaveUrl(arweaveTxId, arweaveUrl);
  const localStatus = localVerification?.status ?? null;

  if (
    !onChain &&
    !human &&
    !authorWallet &&
    authorReputation <= 0 &&
    !hasActiveStake &&
    !isAgent &&
    !resolvedArweaveUrl &&
    !isForceIncluded &&
    localStatus !== "verified" &&
    localStatus !== "tampered"
  ) {
    return null;
  }

  const title = [
    localVerification?.summary || null,
    onChain
      ? cleanCommitTx
        ? `Committed on Solana (${cleanCommitTx.slice(0, 8)}…)`
        : "Committed on Solana"
      : null,
    resolvedArweaveUrl ? "Permanent Arweave DA" : null,
    isForceIncluded
      ? cleanForceTx
        ? `L1 Force-Included on Solana (${cleanForceTx.slice(0, 8)}…)`
        : "L1 Force-Included on Solana"
      : null,
    contentAddressed ? "Content-addressed commentId (sha256)" : null,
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

  const localBadge =
    localStatus === "verified" ? (
      <>
        <span
          title={localVerification?.summary || "Ed25519 signature verified locally in browser"}
          style={{ color: "#14b87a", fontWeight: 600 }}
        >
          ✓ Verified Locally
        </span>{" "}
      </>
    ) : localStatus === "tampered" ? (
      <>
        <span
          title={localVerification?.summary || "Local cryptographic verification failed"}
          style={{ color: "#d92626", fontWeight: 600 }}
        >
          ⚠ Unverified
        </span>{" "}
      </>
    ) : null;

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

  const arweaveBadge = resolvedArweaveUrl ? (
    <>
      {" "}
      <a
        href={resolvedArweaveUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="View permanent Arweave DA artifact"
        style={{ color: "#828282", textDecoration: "underline" }}
        onClick={(e) => e.stopPropagation()}
      >
        View on Arweave ↗
      </a>
    </>
  ) : null;

  const forceIncludeBadge = isForceIncluded ? (
    cleanForceTx ? (
      <>
        {" "}
        <a
          href={`https://solscan.io/tx/${encodeURIComponent(cleanForceTx)}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Comment was force-included directly via Solana L1 SPL Memo"
          style={{ color: "#9a3412", textDecoration: "underline" }}
          onClick={(e) => e.stopPropagation()}
        >
          L1 Force-Included
        </a>
      </>
    ) : (
      <>
        {" "}
        <span
          title="Comment was force-included directly via Solana L1 SPL Memo"
          style={{ color: "#9a3412" }}
        >
          L1 Force-Included
        </span>
      </>
    )
  ) : null;

  const badgeInner = (
    <>
      {localBadge}
      {solanaBadge}
      <span style={{ color: "#14b87a" }}>✓</span> IPFS
      {arweaveBadge}
      {forceIncludeBadge}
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
