import { useState } from "react";
import { useProtocolCommentSubmit } from "../../hooks/useProtocolCommentSubmit";
import { CommentPostError } from "./CommentPostError";
import { HumanityPayoutPrompt } from "./HumanityPayoutPrompt";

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
  const { posting, postError, submitComment } = useProtocolCommentSubmit();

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
      onSuccess();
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
          disabled={posting || !body.trim()}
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
