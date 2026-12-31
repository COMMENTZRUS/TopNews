import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import CryptoSelectedItem from "../components/crypto/cryptoSelectedItem";
import SelectedItemComments from "../components/crypto/cryptoSelectedItemComments";
import { CommentPostError } from "../components/commentProtocol/CommentPostError";
import { HumanityPayoutPrompt } from "../components/commentProtocol/HumanityPayoutPrompt";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { useProtocolCommentSubmit } from "../hooks/useProtocolCommentSubmit";
import { warmWebDelegatedSession, type LegacyComment } from "../lib/commentProtocol/adapter";
import { categoryInstanceForKey } from "../lib/categoryInstances";
import { isPrivateHeadlineBoard } from "../lib/gatedBoard";

export default function CategoryItemPage({ categoryKey }: { categoryKey: string }) {
  const { id } = useParams<{ id: string }>();
  const instance = useMemo(() => categoryInstanceForKey(categoryKey), [categoryKey]);
  const { pathPrefix, title, accent } = instance;
  const { authenticated, user, getAccessToken } = usePrivy();
  const { username } = useViewerSession();
  const isPrivateBoard = isPrivateHeadlineBoard(instance.categoryKey, pathPrefix);

  const [bodyInput, setBodyInput] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [optimisticComments, setOptimisticComments] = useState<LegacyComment[]>([]);
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [resolvedItemTitle, setResolvedItemTitle] = useState<string | null>(null);
  const [itemNotFound, setItemNotFound] = useState(false);
  const activeIdRef = useRef(id ?? "");
  activeIdRef.current = id ?? "";
  const { posting, postError, setPostError, submitComment } = useProtocolCommentSubmit();

  const handleItemResolved = useCallback((resolved: { title?: string } | null) => {
    if (!resolved) {
      setResolvedItemTitle(null);
      setItemNotFound(true);
    } else {
      setResolvedItemTitle(resolved.title ?? null);
      setItemNotFound(false);
    }
  }, []);

  useEffect(() => {
    if (itemNotFound) {
      document.title = `Story not found | ${title} | TopNews Network`;
    } else if (resolvedItemTitle) {
      document.title = `${resolvedItemTitle} | ${title} | TopNews Network`;
    } else {
      document.title = `${title} | TopNews Network`;
    }
    return () => {
      document.title = "TopNews Network";
    };
  }, [resolvedItemTitle, itemNotFound, title]);

  // Pre-warm the Ed25519 delegated session key in the background so posting signs in <2ms.
  useEffect(() => {
    if (!authenticated || !user?.id || isPrivateBoard) return;
    warmWebDelegatedSession(getAccessToken, user.id);
  }, [authenticated, user?.id, getAccessToken, isPrivateBoard]);

  useEffect(() => {
    try {
      localStorage.setItem("tnCommentCategory", instance.categoryKey);
      localStorage.setItem("tnItemPathPrefix", pathPrefix);
      if (id) localStorage.setItem("selectedItem", id);
    } catch {
      /* ignore */
    }
    setBodyInput("");
    setOptimisticComments([]);
    setLiveCommentCount(null);
    setResolvedItemTitle(null);
    setItemNotFound(false);
    setPostError(null);
  }, [id, pathPrefix, instance.categoryKey, setPostError]);

  const handleSubmitComment = async () => {
    const trimmed = bodyInput.trim();
    if (!trimmed) return;
    const submitItemId = id || "";
    const canOptimisticInsert = Boolean(authenticated && username);
    const pendingId = canOptimisticInsert
      ? `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      : null;

    if (pendingId) {
      const pendingNode: LegacyComment = {
        _id: pendingId,
        author: username || "",
        hasCanonicalAuthor: Boolean(username),
        comment: trimmed,
        createdAt: new Date().toISOString(),
        points: 1,
        replies: [],
        replyNodes: [],
        item: submitItemId,
        category: instance.categoryKey,
        isLegacy: isPrivateBoard,
      };
      setBodyInput("");
      setOptimisticComments((prev) => [pendingNode, ...prev]);
    }

    const created = await submitComment({
      body: trimmed,
      pathPrefix,
      itemId: submitItemId,
    });
    if (activeIdRef.current !== submitItemId) return;
    if (created) {
      if (!pendingId) setBodyInput("");
      setOptimisticComments((prev) => {
        const withoutPending = pendingId ? prev.filter((c) => c._id !== pendingId) : prev;
        return [created, ...withoutPending.filter((c) => c._id !== created._id)];
      });
      setRefreshSignal((n) => n + 1);
    } else if (pendingId) {
      // Roll back pending comment and restore draft text if submit failed or was cancelled.
      setOptimisticComments((prev) => prev.filter((c) => c._id !== pendingId));
      setBodyInput((cur) => (cur ? cur : trimmed));
    }
  };

  return (
    <HnPageShell
      wrapperClassName="crypto-news-item-page"
      accentColor={accent}
      pathPrefix={pathPrefix}
      navLeft={<CategoryNavLinks pathPrefix={pathPrefix} title={title} />}
      pageSpaceHeight={10}
      footerMode="compact"
    >
      <table border={0} cellPadding={0} cellSpacing={0} style={{ marginLeft: "10px" }}>
        <tbody>
          <tr>
            <td>
              <table className="fatitem" border={0}>
                <tbody>
                  <tr>
                    <td>
                      <CryptoSelectedItem
                        pathPrefix={pathPrefix}
                        categoryKey={instance.categoryKey}
                        itemId={id}
                        liveCommentCount={liveCommentCount}
                        onItemResolved={handleItemResolved}
                      />
                    </td>
                  </tr>
                  {!itemNotFound ? (
                    <tr>
                      <td>
                        <label htmlFor="comment" className="tn-sr-only">
                          Add a comment
                        </label>
                        <textarea
                          id="comment"
                          name="text"
                          rows={8}
                          cols={80}
                          wrap="virtual"
                          aria-label={
                            authenticated
                              ? "Write a comment"
                              : "Write a comment (sign in required to post)"
                          }
                          value={bodyInput}
                          onFocus={() => {
                            if (authenticated && user?.id && !isPrivateBoard) {
                              warmWebDelegatedSession(getAccessToken, user.id);
                            }
                          }}
                          onChange={(e) => setBodyInput(e.target.value)}
                        />
                        <br />
                        <br />
                        <button
                          type="button"
                          onClick={() => void handleSubmitComment()}
                          disabled={posting || !bodyInput.trim()}
                          aria-describedby="comment-submit-hint"
                          title={
                            !authenticated
                              ? "Sign in required to post a comment"
                              : !bodyInput.trim()
                                ? "Enter a comment to post"
                                : undefined
                          }
                        >
                          {posting ? "Posting..." : "Add Comment"}
                        </button>
                        <span id="comment-submit-hint" className="tn-sr-only">
                          {!authenticated
                            ? "Sign in is required to post a comment."
                            : !bodyInput.trim()
                              ? "Enter text in the comment box to enable posting."
                              : "Submit your comment."}
                        </span>
                        <CommentPostError error={postError} />
                        <HumanityPayoutPrompt />
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              {!itemNotFound ? (
                <>
                  <br />
                  <br />
                  <table border={0} className="comment-tree">
                    <tbody>
                      <tr>
                        <td style={{ paddingLeft: "40px" }}>
                          <SelectedItemComments
                            pathPrefix={pathPrefix}
                            categoryKey={instance.categoryKey}
                            itemId={id}
                            hasSiblingItemMeta
                            refreshSignal={refreshSignal}
                            optimisticComments={optimisticComments}
                            onTotalCountChange={setLiveCommentCount}
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </>
              ) : null}
              <br />
              <br />
            </td>
          </tr>
        </tbody>
      </table>
    </HnPageShell>
  );
}
