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

/** Compact pill shown on feed rows & item headers when a post has a SOL/USDC bounty. */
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
      title={
        awarded
          ? `Bounty of ${amount} ${mint} awarded on Solana`
          : `Open ${amount} ${mint} bounty for the best answer`
      }
      style={{
        display: "inline-block",
        fontSize: "10px",
        lineHeight: "14px",
        fontWeight: 600,
        padding: "1px 6px",
        borderRadius: "10px",
        marginLeft: "4px",
        flexShrink: 0,
        whiteSpace: "nowrap",
        background: awarded ? "#e6f9f0" : "#fff4d6",
        color: awarded ? "#0d7a4f" : "#8a5300",
        border: awarded ? "1px solid #9ce4c4" : "1px solid #f0c96d",
      }}
    >
      {awarded ? `✓ ${amount} ${mint} awarded` : `🏆 ${amount} ${mint} bounty`}
    </span>
  );
}

/** Badge rendered on the winning answer comment once a bounty is paid out. */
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
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: "10px",
        fontWeight: 700,
        padding: "1px 6px",
        borderRadius: "10px",
        marginLeft: "6px",
        background: "#e6f9f0",
        color: "#0d7a4f",
        border: "1px solid #9ce4c4",
      }}
    >
      <span>🏆 Winning Answer · {amount} {mint}</span>
      <a
        href={`https://solscan.io/tx/${encodeURIComponent(txSignature)}`}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: "#0d7a4f", textDecoration: "underline", fontWeight: 500 }}
      >
        tx
      </a>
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
    <span style={{ marginLeft: 6 }}>
      <button
        type="button"
        onClick={() => void handleAward()}
        disabled={pending}
        style={{
          fontSize: "10px",
          fontWeight: 600,
          padding: "1px 6px",
          borderRadius: "4px",
          border: "1px solid #d9a520",
          background: "#fff4d6",
          color: "#7a4900",
          cursor: pending ? "wait" : "pointer",
        }}
      >
        {pending ? "Awarding..." : `🏆 Award ${bounty.bountyAmount} ${bounty.bountyMint}`}
      </button>
      {error ? <span style={{ color: "#c00", fontSize: "10px", marginLeft: 4 }}>{error}</span> : null}
    </span>
  );
}
