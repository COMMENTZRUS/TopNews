import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError } from "../../lib/apiClient";
import { cpMoneyFetch, isUnifiedL1MoneyEnabled } from "../../lib/commentProtocol/l1Money";

type Props = {
  commentId: string;
  authorLabel: string;
  authorWallet?: string;
  authorOwnerWallet?: string;
  hasCanonicalAuthor?: boolean;
  isPrivateBoard?: boolean;
};

export function CommentTipButton({
  commentId,
  authorLabel,
  authorWallet,
  authorOwnerWallet,
  hasCanonicalAuthor,
  isPrivateBoard = false,
}: Props) {
  const { authenticated, login, getAccessToken } = usePrivy();
  const { username } = useViewerSession();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("1");
  const [pending, setPending] = useState(false);
  const sendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [needsFunding, setNeedsFunding] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const cleanAuthor = (authorLabel || "").trim();
  const fallbackWallet = (authorOwnerWallet || authorWallet || "").trim();
  const looksLikeUnresolvedWalletPrefix =
    hasCanonicalAuthor === false ||
    (hasCanonicalAuthor === undefined &&
      Boolean(fallbackWallet) &&
      cleanAuthor === fallbackWallet.slice(0, 8));

  if (
    !cleanAuthor ||
    looksLikeUnresolvedWalletPrefix ||
    (username && username.toLowerCase() === cleanAuthor.toLowerCase())
  ) {
    return null;
  }

  async function onSend() {
    if (sendingRef.current) return;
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

    sendingRef.current = true;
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
      // M-10: Keep private `a-rich-mans-news` board comment IDs strictly off public Comment
      // Protocol L1 by routing private-board tips exclusively through TopNews-API.
      const useL1 = isUnifiedL1MoneyEnabled() && !isPrivateBoard;
      const fetcher = useL1 ? cpMoneyFetch : apiFetch;
      const tipPath = useL1 ? "/api/wallets/me/tip" : "/wallets/me/tip";
      const res = await fetcher(tipPath, {
        method: "POST",
        token,
        json: {
          recipientUsername: cleanAuthor,
          amountUsdc: value,
          commentId,
        },
      });
      if (!res.ok) {
        const text = await extractApiError(res, `Tip failed (${res.status})`);
        setError(text);
        if (/insufficient tip jar/i.test(text)) {
          setNeedsFunding(true);
        }
        return;
      }
      const payload = (await res.json().catch(() => null)) as {
        amountUsdc?: number;
      } | null;

      setSuccess(`Tipped $${(payload?.amountUsdc ?? value).toFixed(2)} USDC`);
      setAmount("1");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tip failed.");
    } finally {
      sendingRef.current = false;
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
