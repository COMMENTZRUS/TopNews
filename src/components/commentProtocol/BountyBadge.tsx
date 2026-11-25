import { useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { sendCommentTip, type TipMint } from "../../lib/commentProtocol/tip";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";

export interface ItemBountyInfo {
  itemId: string;
  itemAuthor: string;
  bountyAmount: number;
  bountyMint: TipMint;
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
  return (
    <span
      className="comhead"
      title={
        awarded
          ? `Bounty of ${amount} ${mint} awarded on Solana`
          : `Open ${amount} ${mint} bounty for the best answer`
      }
      style={{
        fontSize: "10px",
        color: "#666",
        marginLeft: "4px",
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {awarded ? `[awarded: ${amount} ${mint}]` : `[bounty: ${amount} ${mint}]`}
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
  mint: TipMint;
  txSignature: string;
}) {
  return (
    <span className="comhead" style={{ fontSize: "10px", color: "#555" }}>
      | <strong>winning answer</strong> ({amount} {mint} ·{" "}
      <a
        href={`https://solscan.io/tx/${encodeURIComponent(txSignature)}`}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: "#555", textDecoration: "underline" }}
      >
        tx
      </a>
      ){" "}
    </span>
  );
}

/** Owner-only action on open bounty threads: pays via verified Solana tip & marks winner. */
export function AwardBountyButton({
  bounty,
  commentId,
  onAwarded,
}: {
  bounty: ItemBountyInfo;
  commentId: string;
  onAwarded: (winnerCommentId: string, txSignature: string) => void;
}) {
  const { authenticated, login, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAward = async () => {
    if (pending) return;
    if (!authenticated) {
      login();
      return;
    }
    const wallet =
      wallets.find((w) => (w as { chainType?: string }).chainType === "solana") ?? wallets[0];
    const signTx = solanaSignTransactionFromWallet(wallet);
    const fromAddress =
      (wallet as { address?: string })?.address ??
      (wallet as { walletAddress?: string })?.walletAddress;
    if (!fromAddress || !signTx) {
      setError("Connect Solana wallet");
      return;
    }

    const ok = window.confirm(
      `Award ${bounty.bountyAmount} ${bounty.bountyMint} bounty to this answer? Your wallet will sign the verified transfer.`,
    );
    if (!ok) return;

    setPending(true);
    setError(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const sig = await sendCommentTip({
        commentId,
        fromWallet: fromAddress,
        mint: bounty.bountyMint,
        amount: bounty.bountyAmount,
        signTransaction: signTx,
        accessToken: token,
      });

      const res = await fetch(
        `${getApiBase()}/items/${encodeURIComponent(bounty.itemId)}/bounty/award`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ commentId, txSignature: sig }),
        },
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message || "Failed to record bounty award");
      }
      onAwarded(commentId, sig);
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
        {pending ? "awarding..." : `award ${bounty.bountyAmount} ${bounty.bountyMint}`}
      </a>{" "}
      {error ? <span style={{ color: "#c00", fontSize: "10px" }}>({error}) </span> : null}
    </span>
  );
}
