import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import SelectedCommentCard from "../components/crypto/SelectedCommentCard";
import { CommentPostError } from "../components/commentProtocol/CommentPostError";
import { HumanityPayoutPrompt } from "../components/commentProtocol/HumanityPayoutPrompt";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { useProtocolCommentSubmit } from "../hooks/useProtocolCommentSubmit";
import {
  fetchSingleComment,
  isPrivateHeadlineBoard,
  warmWebDelegatedSession,
  type LegacyComment,
} from "../lib/commentProtocol/adapter";
import {
  isGatedRichMansCategoryOrPath,
  isGatedRichMansComment,
} from "../lib/commentProtocol/constants";
import { CATEGORY_INSTANCES, matchCategoryByPathname } from "../lib/categoryInstances";
import { itemThreadHref } from "../lib/itemThreadPath";

export default function CommentReplyPage({ isReply = false }: { isReply?: boolean }) {
  const { id } = useParams<{ id: string }>();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { authenticated, user, getAccessToken } = usePrivy();

  const instance = useMemo(
    () => matchCategoryByPathname(pathname) ?? CATEGORY_INSTANCES[0],
    [pathname],
  );
  const { pathPrefix, categoryKey, title, accent } = instance;

  useEffect(() => {
    if (!authenticated || !user?.id || isPrivateHeadlineBoard(categoryKey, pathPrefix)) return;
    warmWebDelegatedSession(getAccessToken, user.id);
  }, [authenticated, user?.id, getAccessToken, categoryKey, pathPrefix]);

  const [comment, setComment] = useState<LegacyComment | null>(null);
  const [loading, setLoading] = useState(true);
  const [bodyInput, setBodyInput] = useState("");
  const { posting, postError, setPostError, submitComment } = useProtocolCommentSubmit();

  const queryItemId = (searchParams.get("item") || "").trim();
  const rawSearch = searchParams.toString();

  useEffect(() => {
    localStorage.setItem("tnItemPathPrefix", pathPrefix);
    localStorage.setItem("tnCommentCategory", categoryKey);
  }, [pathPrefix, categoryKey]);

  useEffect(() => {
    if (!id) {
      setComment(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setComment(null);
    setPostError(null);
    void (async () => {
      const token = authenticated ? await getAccessToken().catch(() => null) : null;
      const fetched = await fetchSingleComment(id, {
        category: categoryKey,
        itemId: queryItemId || undefined,
        accessToken: token,
        isReply,
      });
      if (cancelled) return;
      if (
        fetched &&
        isGatedRichMansComment(fetched) &&
        !isGatedRichMansCategoryOrPath(null, pathname)
      ) {
        const modeSegment = isReply ? "reply" : "selected";
        navigate(
          `/a-rich-mans-news/comments/${modeSegment}/${encodeURIComponent(id)}${rawSearch ? `?${rawSearch}` : ""}`,
          { replace: true },
        );
        return;
      }
      setComment(fetched);
      if (fetched?.item) {
        localStorage.setItem("selectedItem", fetched.item);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    id,
    authenticated,
    getAccessToken,
    categoryKey,
    queryItemId,
    rawSearch,
    pathname,
    navigate,
    isReply,
    setPostError,
  ]);

  const handleAdjustPoints = useCallback((delta: number) => {
    setComment((prev) => (prev ? { ...prev, points: prev.points + delta } : prev));
  }, []);

  // M5: Never fall back to stale localStorage("selectedItem") on direct reply links.
  const resolvedItemId = String(comment?.item || queryItemId || "").trim();
  const canSubmit = !loading && Boolean(comment) && !posting && Boolean(bodyInput.trim());

  const handleSubmitReply = async () => {
    if (loading || !comment) return;
    if (!resolvedItemId) {
      setPostError(
        "Could not determine the parent story for this comment. Open the story thread directly to reply.",
      );
      return;
    }
    const isPrivateBoard = isPrivateHeadlineBoard(comment.category, pathPrefix);
    const created = await submitComment({
      body: bodyInput,
      pathPrefix,
      itemId: resolvedItemId,
      parentId: comment.isLegacy && !isPrivateBoard ? null : id || null,
      parentAuthor: comment.author ?? null,
      parentAuthorWallet: comment.authorOwnerWallet ?? comment.authorWallet ?? null,
      missingWalletMessage: "Connect a Solana wallet to post replies.",
    });
    if (created) {
      setBodyInput("");
      navigate(
        resolvedItemId ? itemThreadHref(pathPrefix, resolvedItemId) : `${pathPrefix}/comments`,
      );
    }
  };

  return (
    <HnPageShell
      accentColor={accent}
      pathPrefix={pathPrefix}
      pageHeading={`Reply to comment — ${title}`}
      navLeft={<CategoryNavLinks pathPrefix={pathPrefix} title={title} />}
      pageSpaceHeight={10}
      footerMode="full"
    >
      <table border={0} cellPadding={0} cellSpacing={0} style={{ marginLeft: "10px" }}>
        <tbody>
          <tr>
            <td>
              <table className="fatitem" border={0}>
                <tbody>
                  <tr>
                    <td>
                      <SelectedCommentCard
                        comment={comment}
                        loading={loading}
                        showContextLink={!isReply}
                        isReply={isReply}
                        onAdjustPoints={handleAdjustPoints}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ paddingTop: "12px" }}>
                      <label htmlFor="reply" className="tn-sr-only">
                        Write a reply
                      </label>
                      <textarea
                        id="reply"
                        name="text"
                        rows={8}
                        cols={80}
                        wrap="virtual"
                        aria-label={
                          authenticated
                            ? "Write a reply"
                            : "Write a reply (sign in required to post)"
                        }
                        value={bodyInput}
                        onChange={(e) => setBodyInput(e.target.value)}
                      />
                      <br />
                      <br />
                      <button
                        type="button"
                        onClick={() => void handleSubmitReply()}
                        disabled={!canSubmit}
                        aria-describedby="reply-submit-hint"
                        title={
                          !authenticated
                            ? "Sign in required to post a reply"
                            : !bodyInput.trim()
                              ? "Enter a reply to post"
                              : undefined
                        }
                      >
                        {posting ? "Posting..." : "Reply"}
                      </button>
                      <span id="reply-submit-hint" className="tn-sr-only">
                        {!authenticated
                          ? "Sign in is required to post a reply."
                          : !bodyInput.trim()
                            ? "Enter text in the reply box to enable posting."
                            : "Submit your reply."}
                      </span>
                      <CommentPostError error={postError} />
                      <HumanityPayoutPrompt />
                    </td>
                  </tr>
                </tbody>
              </table>
              <br />
              <br />
            </td>
          </tr>
        </tbody>
      </table>
    </HnPageShell>
  );
}
