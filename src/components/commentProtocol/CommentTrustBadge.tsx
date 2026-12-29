import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  buildSafeSolscanTxUrl,
  getCommentProtocolApiBase,
  isValidSolanaTxSig,
  loadCustomIndexerOrigin,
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
  cid?: string;
  localVerification?: LocalVerificationResult;
  authorWallet?: string;
  authorOwnerWallet?: string;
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
  cid,
  localVerification,
  authorWallet,
  authorOwnerWallet,
  commentId,
  authorReputation = 0,
  categoryTag,
  hasActiveStake,
  commentKind,
  compact = true,
}: CommentTrustProps) {
  const [open, setOpen] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const onChain = verifiedOnChain ?? commitmentStatus === "committed";
  const human = humanityTier >= 1;
  const isAgent = commentKind === "agent";
  const cleanCommitTx = commitTxSignature?.trim() || null;
  const cleanForceTx = forceIncludeTxSig?.trim() || null;
  const safeCommitSolscanUrl =
    cleanCommitTx && isValidSolanaTxSig(cleanCommitTx)
      ? buildSafeSolscanTxUrl(cleanCommitTx)
      : null;
  const safeForceSolscanUrl =
    cleanForceTx && isValidSolanaTxSig(cleanForceTx)
      ? buildSafeSolscanTxUrl(cleanForceTx)
      : null;
  const isForceIncluded = source === "solana_force_include" || Boolean(cleanForceTx);
  const resolvedArweaveUrl = safeArweaveUrl(arweaveTxId, arweaveUrl);
  const localStatus = localVerification?.status ?? null;
  const isVerifiedLocally = localStatus === "verified";
  const isTampered = localStatus === "tampered";
  const merkleVerified = localVerification?.merkleValid === true;
  const hasIpfsCid = Boolean(cid?.trim()) && !isTampered;
  const verificationSummary = localVerification?.summary?.trim() || null;

  const updatePopoverPosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const popEl = popoverRef.current;
    const popW = popEl?.offsetWidth || 220;
    const popH = popEl?.offsetHeight || 160;
    const margin = 8;

    let left = rect.left;
    if (left + popW > viewportW - margin) {
      left = Math.max(margin, rect.right - popW);
    }
    if (left + popW > viewportW - margin) {
      left = Math.max(margin, viewportW - popW - margin);
    }

    let top = rect.bottom;
    if (top + popH + 6 > viewportH - margin && rect.top > popH + margin) {
      top = Math.max(margin, rect.top - popH - 4);
    }
    setPopoverCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPopoverCoords(null);
      return;
    }
    updatePopoverPosition();
    const raf = window.requestAnimationFrame(updatePopoverPosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleReposition = () => updatePopoverPosition();
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition);
    };
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const resolvedPassportWallet = authorOwnerWallet?.trim() || authorWallet?.trim() || "";

  if (
    !onChain &&
    !human &&
    !resolvedPassportWallet &&
    authorReputation <= 0 &&
    !hasActiveStake &&
    !isAgent &&
    !resolvedArweaveUrl &&
    !isForceIncluded &&
    !hasIpfsCid &&
    localStatus !== "verified" &&
    localStatus !== "tampered" &&
    localStatus !== "legacy"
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

  const customIndexerOrigin = loadCustomIndexerOrigin();
  const proofBase = (customIndexerOrigin ?? getCommentProtocolApiBase()).replace(/\/+$/, "");
  const proofUrl = commentId
    ? `${proofBase}/api/v1/comment/${encodeURIComponent(commentId)}/proof`
    : null;
  const passportUrl = resolvedPassportWallet
    ? `${PASSPORT_BASE}/passport/${encodeURIComponent(resolvedPassportWallet)}`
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
        maxWidth: "min(280px, calc(100vw - 16px))",
        boxSizing: "border-box",
        fontFamily: "Verdana, Geneva, sans-serif",
        textAlign: "left",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {isVerifiedLocally ? (
        <div style={{ ...rowStyle, color: "#14b87a", fontWeight: 700 }}>
          <span>✓</span>
          <span>Verified Locally</span>
        </div>
      ) : isTampered ? (
        <div style={{ ...rowStyle, color: "#d92626", fontWeight: 700 }}>
          <span>⚠</span>
          <span>Unverified</span>
        </div>
      ) : (
        <div style={{ ...rowStyle, color: "#666666", fontWeight: 700 }}>
          <span>○</span>
          <span>Legacy / Unverified</span>
        </div>
      )}

      {verificationSummary ? (
        <div
          style={{
            fontSize: "9.5px",
            lineHeight: 1.35,
            color: isTampered ? "#b91c1c" : "#555",
            whiteSpace: "normal",
            wordBreak: "break-word",
          }}
        >
          {verificationSummary}
        </div>
      ) : null}

      {merkleVerified && !isTampered ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          <span>Merkle proof verified</span>
        </div>
      ) : null}

      {onChain ? (
        <div style={rowStyle}>
          <span style={{ color: isTampered ? "#d92626" : merkleVerified ? "#14b87a" : "#666" }}>
            {isTampered ? "⚠" : merkleVerified ? "✓" : "•"}
          </span>
          {safeCommitSolscanUrl ? (
            <a
              href={safeCommitSolscanUrl}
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

      {hasIpfsCid ? (
        <div style={rowStyle}>
          <span style={{ color: "#14b87a" }}>✓</span>
          <span>Stored on IPFS</span>
        </div>
      ) : null}

      {resolvedArweaveUrl ? (
        <div style={rowStyle}>
          <span style={{ color: isTampered ? "#d92626" : "#14b87a" }}>
            {isTampered ? "⚠" : "✓"}
          </span>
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
          {safeForceSolscanUrl ? (
            <a
              href={safeForceSolscanUrl}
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
          <span style={{ color: isTampered ? "#666" : "#14b87a" }}>
            {isTampered ? "•" : "✓"}
          </span>
          <span>Human verified</span>
        </div>
      ) : null}

      {hasActiveStake ? (
        <div style={rowStyle}>
          <span style={{ color: isTampered ? "#666" : "#14b87a" }}>
            {isTampered ? "•" : "✓"}
          </span>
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

  const triggerGlyph = isVerifiedLocally ? "✓" : isTampered ? "⚠" : "○";
  const triggerColor = isVerifiedLocally ? "#14b87a" : isTampered ? "#d92626" : "#828282";
  const triggerAriaLabel = isVerifiedLocally
    ? "Verified comment details"
    : isTampered
      ? "Tampered or unverified comment details"
      : "Unverified legacy comment details";

  return (
    <span
      ref={rootRef}
      className="cp-trust-badge"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        cancelClose();
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        scheduleClose();
      }}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        marginLeft: "4px",
        verticalAlign: "baseline",
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={triggerAriaLabel}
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
          color: triggerColor,
          fontFamily: "inherit",
        }}
      >
        {triggerGlyph}
      </button>

      {open ? (
        <div
          ref={popoverRef}
          onPointerEnter={(e) => {
            if (e.pointerType !== "mouse") return;
            cancelClose();
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== "mouse") return;
            scheduleClose();
          }}
          style={
            popoverCoords
              ? {
                  position: "fixed",
                  top: `${popoverCoords.top}px`,
                  left: `${popoverCoords.left}px`,
                  paddingTop: "4px",
                  zIndex: 400,
                }
              : {
                  position: "absolute",
                  top: "100%",
                  left: 0,
                  paddingTop: "4px",
                  zIndex: 400,
                  visibility: "hidden",
                }
          }
        >
          {menuContent}
        </div>
      ) : null}
    </span>
  );
}
