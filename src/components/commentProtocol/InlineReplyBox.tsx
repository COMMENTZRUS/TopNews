import { useState } from "react";
import { Link } from "react-router-dom";
import {
  usePrivy,
  useSignMessage,
  useViewerSession,
  useWallets,
} from "../../assets/providers/authBridge";
import { postItemComment } from "../../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";

type Props = {
  parentId: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  itemId: string;
  pathPrefix: string;
  onSuccess: () => void;
  onCancel: () => void;
};

export function InlineReplyBox({
  parentId,
  parentAuthor,
  parentAuthorWallet,
  itemId,
  pathPrefix,
  onSuccess,
  onCancel,
}: Props) {
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { authenticated, login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets, ensureSolanaWallet } = useWallets();

  const solanaWallet =
    wallets.find((w) => (w as { chainType?: string }).chainType === "solana") ??
    wallets[0] ??
    null;

  const handleSubmit = async () => {
    const trimmed = body.trim();
    if (!trimmed || submitting) return;
    setError(null);

    if (!authenticated) {
      login();
      return;
    }
    const username = await resolveUsername();
    if (!username) {
      login();
      return;
    }
    const walletAddress = solanaWallet?.address ?? (await ensureSolanaWallet());
    if (!walletAddress) {
      setError("Connect a Solana wallet to post replies.");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      await postItemComment({
        body: trimmed,
        pathPrefix,
        itemId,
        parentId,
        parentAuthor,
        parentAuthorWallet,
        walletAddress,
        accessToken: token,
        signMessage: async (message, address) => {
          const { signature } = await signMessage(
            { message },
            { address, uiOptions: { showWalletUIs: false } },
          );
          return signature;
        },
        signTransaction: solanaSignTransactionFromWallet(solanaWallet),
      });
      setBody("");
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reply failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 8 }}>
      <textarea
        rows={4}
        cols={60}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write your reply..."
        style={{
          display: "block",
          width: "min(520px, 100%)",
          fontSize: 12,
          padding: 6,
          boxSizing: "border-box",
        }}
        autoFocus
      />
      <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={submitting || !body.trim()}
          style={{ fontSize: 11, cursor: submitting ? "wait" : "pointer" }}
        >
          {submitting ? "Posting..." : "Post reply"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          style={{
            fontSize: 11,
            background: "none",
            border: "none",
            color: "#666",
            cursor: "pointer",
            textDecoration: "underline",
          }}
        >
          cancel
        </button>
        {error ? (
          <span style={{ fontSize: 11, color: "#c00" }}>
            {error}
            {/human verification required/i.test(error) ? (
              <>
                {" "}
                <Link
                  to="/profile?verifyHuman=1#usdc-wallets"
                  style={{ color: "#053eff", fontWeight: 700, textDecoration: "underline" }}
                >
                  Add $1.00 USDC on Profile →
                </Link>
              </>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}
