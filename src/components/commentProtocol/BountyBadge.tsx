import { useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";

export interface ItemBountyInfo {
  itemId: string;
  itemAuthor: string;
  bountyAmount: number;
  bountyMint: "USDC" | "SOL";
  bountyWinnerCommentId?: string | null;
  bountyAwardedTx?: string | null;
}

/** Minimal HN-style inline tag shown on feed rows & item headers only when a post has a bounty. */
export function ItemBountyPill({
  amount,
  mint,
  awardedTx,
}: {
  amount?: number | null;
  mint?: string | null;
  awardedTx?: string | null;
}) {
  if (!amount || amount <= 0 || !mint) return null;
  const awarded = Boolean(awardedTx);
  const label = mint === "USDC" ? `$${amount} USDC` : `${amount} ${mint}`;
  return (
    <span
      className="comhead"
      title={
        awarded
          ? `Bounty of ${label} awarded`
          : `Open ${label} bounty for the best answer`
      }
      style={{
        fontSize: "10px",
        color: "#666",
        marginLeft: "4px",
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {awarded ? `[awarded: ${label}]` : `[bounty: ${label}]`}
    </span>
  );
}

/** Subtle inline comhead tag rendered on the winning answer comment once a bounty is paid out. */
export function WinningAnswerBadge({
  amount,
  mint,
  txSignature,
}: {
  amount: number;
  mint: "USDC" | "SOL";
  txSignature: string;
}) {
  const label = mint === "USDC" ? `$${amount} USDC` : `${amount} ${mint}`;
  const isOnChainSig = /^[1-9A-HJ-NP-Za-km-z]{32,128}$/.test(txSignature);
  return (
    <span className="comhead" style={{ fontSize: "10px", color: "#555" }}>
      | <strong>winning answer</strong> ({label}
      {isOnChainSig ? (
        <>
          {" · "}
          <a
            href={`https://solscan.io/tx/${encodeURIComponent(txSignature)}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#555", textDecoration: "underline" }}
          >
            tx
          </a>
        </>
      ) : null}
      ){" "}
    </span>
  );
}

/** Owner-only action on open bounty threads: pays the winner in USDC from the author's Tip Jar. */
export function AwardBountyButton({
  bounty,
  commentId,
  recipientUsername,
  onAwarded,
}: {
  bounty: ItemBountyInfo;
  commentId: string;
  recipientUsername?: string;
  onAwarded: (winnerCommentId: string, txSignature: string) => void;
}) {
  const { authenticated, login, getAccessToken } = usePrivy();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsFunding, setNeedsFunding] = useState(false);

  const recipient = (recipientUsername || "").trim();
  const amountLabel = `$${bounty.bountyAmount} USDC`;

  const handleAward = async () => {
    if (pending) return;
    if (!authenticated) {
      login();
      return;
    }
    if (!recipient) {
      setError("Missing recipient username");
      return;
    }

    const ok = window.confirm(
      `Award ${amountLabel} bounty to ${recipient}? This will be paid in USDC from your Tip Jar.`,
    );
    if (!ok) return;

    setPending(true);
    setError(null);
    setNeedsFunding(false);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }

      const res = await fetch(
        `${getApiBase()}/items/${encodeURIComponent(bounty.itemId)}/bounty/award`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ commentId, recipientUsername: recipient }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          message?: string | string[];
        } | null;
        const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
        const text = msg || "Failed to award bounty";
        if (/insufficient tip jar/i.test(text)) {
          setNeedsFunding(true);
        }
        throw new Error(text);
      }
      const data = (await res.json().catch(() => null)) as { bountyAwardedTx?: string } | null;
      onAwarded(commentId, data?.bountyAwardedTx || `usdc-bounty:${bounty.itemId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Award failed");
    } finally {
      setPending(false);
    }
  };

  return (
    <span>
      |{" "}
      <a
        href="#award-bounty"
        onClick={(e) => {
          e.preventDefault();
          void handleAward();
        }}
        style={{
          color: "#828282",
          cursor: pending ? "wait" : "pointer",
          textDecoration: "underline",
        }}
      >
        {pending ? "awarding..." : `award ${amountLabel}`}
      </a>{" "}
      {error ? (
        <span style={{ color: "#c00", fontSize: "10px" }}>
          ({error}
          {needsFunding ? (
            <>
              {" · "}
              <Link to="/profile" style={{ color: "#053eff", textDecoration: "underline" }}>
                Fund Tip Jar
              </Link>
            </>
          ) : null}
          ){" "}
        </span>
      ) : null}
    </span>
  );
}
