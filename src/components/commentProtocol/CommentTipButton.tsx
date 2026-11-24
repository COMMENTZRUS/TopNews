import { useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { sendCommentTip, type TipMint } from "../../lib/commentProtocol/tip";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";

type Props = {
  commentId: string;
  authorLabel: string;
};

export function CommentTipButton({ commentId, authorLabel }: Props) {
  const { authenticated, login, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const [open, setOpen] = useState(false);
  const [mint, setMint] = useState<TipMint>("SOL");
  const [amount, setAmount] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSend() {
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
      setError("Connect a Solana wallet to tip.");
      return;
    }
    const value = Number(amount.trim());
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a valid amount.");
      return;
    }

    setPending(true);
    setError(null);
    setSuccess(null);
    try {
      const token = await getAccessToken();
      const sig = await sendCommentTip({
        commentId,
        fromWallet: fromAddress,
        mint,
        amount: value,
        signTransaction: signTx,
        accessToken: token,
      });
      setSuccess(`Sent · ${sig.slice(0, 8)}…`);
      setAmount("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tip failed.");
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="cp-tip-link"
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "#828282",
          fontSize: "10px",
          padding: 0,
          marginLeft: "4px",
        }}
        onClick={() => setOpen(true)}
      >
        tip
      </button>
    );
  }

  return (
    <span style={{ marginLeft: 6, fontSize: 10, color: "#828282" }}>
      <select
        value={mint}
        onChange={(e) => setMint(e.target.value as TipMint)}
        style={{ fontSize: 10, marginRight: 4 }}
      >
        <option value="SOL">SOL</option>
        <option value="USDC">USDC</option>
      </select>
      <input
        type="number"
        min={0}
        step={mint === "SOL" ? 0.001 : 0.01}
        placeholder="amt"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        style={{ width: 52, fontSize: 10, marginRight: 4 }}
      />
      <button type="button" disabled={pending} onClick={() => void onSend()} style={{ fontSize: 10 }}>
        {pending ? "…" : "send"}
      </button>{" "}
      <button type="button" onClick={() => setOpen(false)} style={{ fontSize: 10 }}>
        ✕
      </button>
      {error ? <span style={{ color: "#c00" }}> {error}</span> : null}
      {success ? <span style={{ color: "#14b87a" }}> {success}</span> : null}
      <span style={{ display: "none" }}>{authorLabel}</span>
    </span>
  );
}
