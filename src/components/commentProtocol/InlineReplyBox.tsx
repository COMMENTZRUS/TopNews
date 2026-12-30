import { useEffect, useState } from "react";
import { usePrivy } from "../../assets/providers/authBridge";
import { useProtocolCommentSubmit } from "../../hooks/useProtocolCommentSubmit";
import { warmWebDelegatedSession, type LegacyComment } from "../../lib/commentProtocol/adapter";
import { isPrivateHeadlineBoard } from "../../lib/gatedBoard";
import { CommentPostError } from "./CommentPostError";
import { HumanityPayoutPrompt } from "./HumanityPayoutPrompt";

type Props = {
  parentId: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  itemId: string;
  pathPrefix: string;
  onSuccess: (created?: LegacyComment) => void;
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
  const { authenticated, user, getAccessToken } = usePrivy();
  const { posting, postError, submitComment } = useProtocolCommentSubmit();

  useEffect(() => {
    if (!authenticated || !user?.id || isPrivateHeadlineBoard(null, pathPrefix)) return;
    warmWebDelegatedSession(getAccessToken, user.id);
  }, [authenticated, user?.id, getAccessToken, pathPrefix]);

  const handleSubmit = async () => {
    const created = await submitComment({
      body,
      pathPrefix,
      itemId,
      parentId,
      parentAuthor,
      parentAuthorWallet,
      missingWalletMessage: "Connect a Solana wallet to post replies.",
    });
    if (created) {
      setBody("");
      onSuccess(created);
    }
  };

  return (
    <div style={{ marginTop: 6, marginBottom: 8 }}>
      <textarea
        rows={4}
        cols={60}
        aria-label={
          authenticated
            ? "Write your reply"
            : "Write your reply (sign in required to post)"
        }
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
          disabled={posting || !body.trim()}
          title={
            !authenticated
              ? "Sign in required to post a reply"
              : !body.trim()
                ? "Enter a reply to post"
                : undefined
          }
          style={{ fontSize: 11, cursor: posting ? "wait" : "pointer" }}
        >
          {posting ? "Posting..." : "Post reply"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={posting}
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
        <CommentPostError error={postError} marginLeft={0} />
      </div>
      <HumanityPayoutPrompt compact />
    </div>
  );
}
