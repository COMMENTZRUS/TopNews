import { useEffect, useRef, useState } from "react";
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
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  const onChain = verifiedOnChain ?? commitmentStatus === "committed";
  const human = humanityTier >= 1;
  const isAgent = commentKind === "agent";
  const cleanCommitTx = commitTxSignature?.trim() || null;
  const cleanForceTx = forceIncludeTxSig?.trim() || null;
  const isForceIncluded = source === "solana_force_include" || Boolean(cleanForceTx);
  const resolvedArweaveUrl = safeArweaveUrl(arweaveTxId, arweaveUrl);
  const localStatus = localVerification?.status ?? null;
  const isTampered = localStatus === "tampered";

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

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

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  const proofUrl = commentId
    ? `${PASSPORT_BASE}/api/v1/comment/${encodeURIComponent(commentId)}/proof`
    : null;
  const passportUrl = authorWallet
    ? `${PASSPORT_BASE}/passport/${encodeURIComponent(authorWallet)}`
    : null;

  const rowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "5px",
    fontSize: "10.5px",
    lineHeight: 1.45,
    color: "#333",
    whiteSpace: "nowrap",
  };

  const linkStyle: React.CSSProperties = {
    color: "#053eff",
    textDecoration: "underline",
  };

  const menuContent = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        backgroundColor: "#ffffff",
        border: "1px solid #d5dede",
        borderRadius: "6px",
        boxShadow: "0 6px 18px rgba(0, 0, 0, 0.14)",
        padding: "8px 10px",
        minWidth: "180px",
        fontFamily: "Verdana, Geneva, sans-serif",
        textAlign: "left",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {localStatus === "verified" ? (
        <div style={{ ...rowStyle, color: "#14b87a", fontWeight: 700 }}>
          <span>✓</span>
          <span>Verified Locally</span>
        </div>
      ) : isTampered ? (
        <div style={{ ...rowStyle, color: "#d92626", fontWeight: 700 }}>
          <span>⚠</span>
          <span>Unverified</span>
        </div>
      ) : null}

      {onChain ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          {cleanCommitTx ? (
            <a
              href={`https://solscan.io/tx/${encodeURIComponent(cleanCommitTx)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="View Solana Merkle commitment transaction on Solscan"
              style={linkStyle}
            >
              Solana TX ↗
            </a>
          ) : (
            <span>Committed on Solana</span>
          )}
        </div>
      ) : null}

      <div style={rowStyle}>
        <span style={{ color: "#14b87a" }}>✓</span>
        <span>Stored on IPFS</span>
      </div>

      {resolvedArweaveUrl ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          <a
            href={resolvedArweaveUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="View permanent Arweave DA artifact"
            style={linkStyle}
          >
            View on Arweave ↗
          </a>
        </div>
      ) : null}

      {isForceIncluded ? (
        <div style={rowStyle}>
          <span style={{ color: "#9a3412" }}>⚡</span>
          {cleanForceTx ? (
            <a
              href={`https://solscan.io/tx/${encodeURIComponent(cleanForceTx)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="Comment was force-included directly via Solana L1 SPL Memo"
              style={{ ...linkStyle, color: "#9a3412" }}
            >
              L1 Force-Included ↗
            </a>
          ) : (
            <span style={{ color: "#9a3412" }}>L1 Force-Included</span>
          )}
        </div>
      ) : null}

      {human ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          <span>Human verified</span>
        </div>
      ) : null}

      {hasActiveStake ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          <span>Reputation staked</span>
        </div>
      ) : null}

      {isAgent ? (
        <div style={{ ...rowStyle, color: "#666" }}>
          <span>•</span>
          <span>Agent comment</span>
        </div>
      ) : null}

      {contentAddressed ? (
        <div style={{ ...rowStyle, color: "#666", fontSize: "9.5px" }}>
          <span>#</span>
          <span>Content-addressed ID</span>
        </div>
      ) : null}

      {onChainBatchId ? (
        <div style={{ ...rowStyle, color: "#666", fontSize: "9.5px" }}>
          <span>Batch {onChainBatchId}</span>
        </div>
      ) : null}

      {categoryTag && authorReputation >= 25 ? (
        <div style={{ ...rowStyle, color: "#666", fontSize: "9.5px" }}>
          <span>
            {categoryTag} · rep {authorReputation}
          </span>
        </div>
      ) : null}

      {passportUrl || proofUrl ? (
        <div
          style={{
            marginTop: "3px",
            paddingTop: "5px",
            borderTop: "1px solid #ececec",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            fontSize: "10px",
          }}
        >
          {passportUrl ? (
            <a
              href={passportUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={linkStyle}
            >
              Passport ↗
            </a>
          ) : null}
          {proofUrl ? (
            <a
              href={proofUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#666", textDecoration: "underline" }}
            >
              Proof ↗
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  if (!compact) {
    return <div className="cp-trust-badge-block">{menuContent}</div>;
  }

  return (
    <span
      ref={rootRef}
      className="cp-trust-badge"
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        marginLeft: "4px",
        verticalAlign: "baseline",
      }}
    >
      <button
        type="button"
        aria-label={isTampered ? "Unverified comment details" : "Verified comment details"}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          cancelClose();
          setOpen((prev) => !prev);
        }}
        style={{
          background: "none",
          border: "none",
          padding: "0 2px",
          margin: 0,
          cursor: "pointer",
          fontSize: "11px",
          fontWeight: 700,
          lineHeight: 1,
          color: isTampered ? "#d92626" : "#14b87a",
          fontFamily: "inherit",
        }}
      >
        {isTampered ? "⚠" : "✓"}
      </button>

      {open ? (
        <div
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            paddingTop: "4px",
            zIndex: 400,
          }}
        >
          {menuContent}
        </div>
      ) : null}
    </span>
  );
}
