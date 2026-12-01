import { useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";

type Props = {
  commentId: string;
  authorLabel: string;
};

export function CommentTipButton({ commentId, authorLabel }: Props) {
  const { authenticated, login, getAccessToken } = usePrivy();
  const { username } = useViewerSession();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("1");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsFunding, setNeedsFunding] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const cleanAuthor = (authorLabel || "").trim();
  if (!cleanAuthor || (username && username === cleanAuthor)) {
    return null;
  }

  async function onSend() {
    if (!authenticated) {
      login();
      return;
    }
    const value = Number(amount.trim());
    if (!Number.isFinite(value) || value < 0.01) {
      setError("Min $0.01 USDC.");
      setNeedsFunding(false);
      return;
    }

    setPending(true);
    setError(null);
    setNeedsFunding(false);
    setSuccess(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await fetch(`${getApiBase()}/wallets/me/tip`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipientUsername: cleanAuthor,
          amountUsdc: value,
          commentId,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        amountUsdc?: number;
        message?: string | string[];
      } | null;

      if (!res.ok) {
        const msg = Array.isArray(payload?.message) ? payload.message[0] : payload?.message;
        const text = msg || `Tip failed (${res.status})`;
        setError(text);
        if (/insufficient tip jar/i.test(text)) {
          setNeedsFunding(true);
        }
        return;
      }

      setSuccess(`Tipped $${(payload?.amountUsdc ?? value).toFixed(2)} USDC`);
      setAmount("1");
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
        title={`Tip ${cleanAuthor} USDC`}
        aria-label={`Tip ${cleanAuthor} USDC`}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          fontSize: "12px",
          lineHeight: 1,
          padding: 0,
          marginLeft: "4px",
          verticalAlign: "middle",
        }}
        onClick={() => setOpen(true)}
      >
        💰
      </button>
    );
  }

  return (
    <span style={{ marginLeft: 6, fontSize: 10, color: "#828282" }}>
      <span style={{ marginRight: 2 }}>$</span>
      <input
        type="number"
        min={0.01}
        step={0.5}
        placeholder="USDC"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        style={{ width: 52, fontSize: 10, marginRight: 4 }}
        aria-label="Tip amount in USDC"
      />
      <span style={{ marginRight: 4 }}>USDC</span>
      <button type="button" disabled={pending} onClick={() => void onSend()} style={{ fontSize: 10 }}>
        {pending ? "…" : "send"}
      </button>{" "}
      <button type="button" onClick={() => setOpen(false)} style={{ fontSize: 10 }}>
        ✕
      </button>
      {error ? (
        <span style={{ color: "#c00", marginLeft: 4 }}>
          {error}{" "}
          {needsFunding ? (
            <Link to="/profile" style={{ color: "#053eff", textDecoration: "underline" }}>
              Fund Tip Jar
            </Link>
          ) : null}
        </span>
      ) : null}
      {success ? <span style={{ color: "#0d7a4f", marginLeft: 4 }}>{success}</span> : null}
    </span>
  );
}
