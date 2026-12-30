import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession, useWallets } from "../assets/providers/authBridge";
import CategoryItemsFeed from "../components/category/CategoryItemsFeed";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError } from "../lib/apiClient";
import {
  invalidateAllCachedFeeds,
  prependItemToCachedFeeds,
  type CategoryItemsListMode,
  type FeedItem,
} from "../lib/feedPrefetch";
import {
  formatSubmitTitleForType,
  isAskItem,
  isShowItem,
  type SubmitPostType,
} from "../lib/askShow";
import {
  matchCategoryByPathname,
  matchCategoryInstance,
  pathPrefixForCategoryKey,
} from "../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../lib/itemThreadPath";
import { isGatedRichMansCategoryOrPath, isPrivateHeadlineBoard } from "../lib/gatedBoard";
import { DEFAULT_ITEM_EMOJI } from "../lib/submitEmojis";

const CategoryJobSubmitForm = lazy(() => import("../components/category/CategoryJobSubmitForm"));
const CategoryJobsFeed = lazy(() => import("../components/category/CategoryJobsFeed"));
const CommentsPage = lazy(() => import("../components/crypto/cryptoCommentItems2"));
const BoardPrizePoolBar = lazy(() => import("../components/category/BoardPrizePoolBar"));
const SubmitEmojiRow = lazy(() =>
  import("../components/SubmitEmojiRow").then((m) => ({ default: m.SubmitEmojiRow })),
);

type DuplicateItemHit = {
  id: string;
  title: string;
  category?: string;
  points?: number;
};

export default function CategoryInstancePage() {
  const { login, authenticated, getAccessToken, user } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { wallets } = useWallets();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const requestedPostType = useMemo<SubmitPostType>(() => {
    const t = new URLSearchParams(search).get("type")?.trim().toLowerCase();
    return t === "ask" || t === "show" ? t : "story";
  }, [search]);
  const [submitPostType, setSubmitPostType] = useState<SubmitPostType>(requestedPostType);
  const [submitEmoji, setSubmitEmoji] = useState(DEFAULT_ITEM_EMOJI);

  useEffect(() => {
    setSubmitPostType(requestedPostType);
  }, [pathname, requestedPostType]);
  const [submitTitleDraft, setSubmitTitleDraft] = useState("");
  const [submitUrlDraft, setSubmitUrlDraft] = useState("");
  const [fetchingTitle, setFetchingTitle] = useState(false);
  const [urlMetaNotice, setUrlMetaNotice] = useState<string | null>(null);
  const [duplicateItem, setDuplicateItem] = useState<DuplicateItemHit | null>(null);
  const [showBountyForm, setShowBountyForm] = useState(false);
  const [bountyAmountDraft, setBountyAmountDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const inspectSubmitUrl = async (rawUrl: string, shouldFetchTitle: boolean, silent = false) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setDuplicateItem(null);
      setUrlMetaNotice(null);
      return;
    }
    if (!/^https?:\/\/\S+/i.test(trimmed)) {
      if (shouldFetchTitle && !silent) setUrlMetaNotice("Enter a full http:// or https:// URL first.");
      setDuplicateItem(null);
      return;
    }
    // GET /items/url-meta requires PrivyAuthGuard; avoid noisy 401 on silent blur when logged out.
    if (silent && !authenticated) return;

    if (shouldFetchTitle) setFetchingTitle(true);
    setUrlMetaNotice(null);
    try {
      const token = authenticated ? await getAccessToken() : null;
      if (!token) {
        if (shouldFetchTitle && !silent) setUrlMetaNotice("Sign in to fetch page title.");
        return;
      }
      const params = new URLSearchParams({
        url: trimmed,
        fetchTitle: shouldFetchTitle ? "1" : "0",
      });
      const res = await apiFetch(`/items/url-meta?${params.toString()}`, {
        method: "GET",
        token,
      });
      if (!res.ok) {
        if (shouldFetchTitle && !silent) {
          setUrlMetaNotice(
            res.status === 401
              ? "Sign in to fetch page title."
              : "Could not fetch page title.",
          );
        }
        return;
      }
      const data = (await res.json()) as {
        title?: string | null;
        reason?: "ok" | "blocked" | "empty";
        existingItem?: DuplicateItemHit | null;
      };
      setDuplicateItem(data.existingItem ?? null);
      if (shouldFetchTitle) {
        if (data.title) {
          setSubmitTitleDraft(data.title);
        } else if (data.reason === "blocked") {
          setUrlMetaNotice(
            "This site blocks automated title lookup (bot protection) — please paste the headline.",
          );
        } else {
          setUrlMetaNotice("No page title found at that URL.");
        }
      }
    } catch {
      if (shouldFetchTitle && !silent) setUrlMetaNotice("Could not reach URL metadata service.");
    } finally {
      if (shouldFetchTitle) setFetchingTitle(false);
    }
  };

  const parsed = useMemo(() => matchCategoryInstance(pathname), [pathname]);

  useEffect(() => {
    if (!parsed) return;
    document.title = `${parsed.def.title} | TopNews Network`;
    return () => {
      document.title = "TopNews Network";
    };
  }, [parsed]);

  if (!parsed) {
    const fallbackBoard = matchCategoryByPathname(pathname);
    return (
      <HnPageShell
        wrapperClassName="category-instance-page"
        accentColor={fallbackBoard?.accent ?? "#053eff"}
        pathPrefix={fallbackBoard?.pathPrefix}
        pageHeading="Page not found"
        navLeft={
          fallbackBoard ? (
            <CategoryNavLinks pathPrefix={fallbackBoard.pathPrefix} title={fallbackBoard.title} />
          ) : (
            <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
              <Link to="/" style={{ color: "white" }}>
                TopNews Network
              </Link>
            </b>
          )
        }
        footerMode="compact"
        contentStyle={{
          padding: "24px 20px",
          fontFamily: "Verdana, Geneva, sans-serif",
          fontSize: "12px",
          color: "#222",
        }}
      >
        <div
          className="category-unknown"
          style={{
            maxWidth: "560px",
            margin: "12px auto",
            padding: "16px 18px",
            backgroundColor: "#fff",
            border: "1px solid #d5dede",
            borderRadius: "4px",
            textAlign: "left",
            lineHeight: 1.6,
          }}
        >
          <div style={{ fontSize: "14px", fontWeight: 700, color: "#111", marginBottom: "6px" }}>
            Page not found
          </div>
          <p style={{ margin: "0 0 12px", color: "#555" }}>
            We couldn&apos;t find a board view for <code>{pathname}</code>.
          </p>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
            {fallbackBoard ? (
              <Link
                to={fallbackBoard.pathPrefix}
                style={{
                  color: "#053eff",
                  fontWeight: 700,
                  textDecoration: "underline",
                }}
              >
                ← Back to {fallbackBoard.title}
              </Link>
            ) : null}
            <Link
              to="/"
              style={{
                color: fallbackBoard ? "#555" : "#053eff",
                fontWeight: fallbackBoard ? 400 : 700,
                textDecoration: "underline",
              }}
            >
              TopNews Network Home
            </Link>
          </div>
        </div>
      </HnPageShell>
    );
  }

  const { def, view } = parsed;
  const { title, accent, pathPrefix, categoryKey } = def;

  const handleCategorySubmit = async (
    event: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement>,
  ) => {
    event.preventDefault();
    if (submitting) return;
    const current = event.currentTarget as HTMLFormElement | HTMLButtonElement;
    const form =
      current instanceof HTMLFormElement
        ? current
        : (current.closest("form") as HTMLFormElement | null);
    if (!form) {
      alert("Submit failed. Please reload and try again.");
      return;
    }

    const username = await resolveUsername();
    if (!username) {
      login();
      return;
    }

    const formData = new FormData(form);
    const rawSubmitTitle = String(formData.get("title") || "").trim();
    const submitUrl = String(formData.get("url") || "").trim();
    const submitText = String(formData.get("text") || "").trim();

    if (!rawSubmitTitle) {
      alert("Title is required.");
      return;
    }

    const submitTitle = formatSubmitTitleForType(
      rawSubmitTitle,
      submitPostType,
      title,
      categoryKey,
    );

    const hasBountyInput = showBountyForm && Boolean(bountyAmountDraft.trim());
    const parsedBounty = hasBountyInput ? Number(bountyAmountDraft.trim()) : 0;
    if (
      hasBountyInput &&
      (!Number.isFinite(parsedBounty) || parsedBounty < 0.01 || parsedBounty > 100_000)
    ) {
      alert("Bounty amount must be between $0.01 and $100,000 USDC.");
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const payload: Record<string, unknown> = {
        title: submitTitle,
        emoji: submitEmoji,
        url: submitUrl,
        text: submitText,
        category: categoryKey,
      };
      if (parsedBounty > 0) {
        payload.bountyAmount = parsedBounty;
        payload.bountyMint = "USDC";
      }
      const response = await apiFetch("/items", {
        method: "POST",
        token,
        json: payload,
      });

      if (!response.ok) {
        const details = await extractApiError(response, "");
        alert(details ? `Submit failed: ${details}` : "Submit failed. Please try again.");
        return;
      }

      const createdItem = (await response.json().catch(() => null)) as {
        id?: string;
        _id?: string;
      } | null;
      const createdItemId = String(createdItem?._id ?? createdItem?.id ?? "").trim();
      if (
        createdItemId &&
        user?.id &&
        !isPrivateHeadlineBoard(categoryKey, pathPrefix) &&
        !isGatedRichMansCategoryOrPath(categoryKey, pathPrefix)
      ) {
        const [{ postHeadlineComment }, { selectSolanaWallet }] = await Promise.all([
          import("../lib/commentProtocol/adapter"),
          import("../lib/usdcTransfers"),
        ]);
        const primarySolanaWallet = selectSolanaWallet(wallets);
        const ownerWallet =
          primarySolanaWallet?.address || primarySolanaWallet?.walletAddress || null;
        await Promise.race([
          postHeadlineComment({
            itemId: createdItemId,
            pathPrefix,
            categoryKey,
            title: submitTitle,
            url: submitUrl,
            text: submitText,
            authorUsername: username,
            ownerWallet,
            ownerId: user.id,
            accessToken: token,
            getAccessToken,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
      }

      setSubmitTitleDraft("");
      setSubmitUrlDraft("");
      setDuplicateItem(null);
      setUrlMetaNotice(null);
      setShowBountyForm(false);
      setBountyAmountDraft("");
      if (createdItem && createdItemId && !isPrivateHeadlineBoard(categoryKey, pathPrefix)) {
        prependItemToCachedFeeds(categoryKey, createdItem as FeedItem);
      } else {
        invalidateAllCachedFeeds();
      }
      const nextRoute =
        submitPostType === "ask" ||
        (submitPostType === "story" && isAskItem({ title: submitTitle, url: submitUrl, text: submitText }, categoryKey))
          ? `${pathPrefix}/ask`
          : submitPostType === "show" ||
              (submitPostType === "story" && isShowItem({ title: submitTitle }, categoryKey))
            ? `${pathPrefix}/show`
            : pathPrefix;
      setSubmitPostType("story");
      navigate(nextRoute);
    } catch {
      alert("Network error submitting story. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const feedMode: CategoryItemsListMode | null =
    view === "new"
      ? "newest"
      : view === "ask"
        ? "ask"
        : view === "show"
          ? "show"
          : view === "main"
            ? "main"
            : null;

  const body =
    view === "submit" ? (
      <table border={0}>
        <tbody>
          <tr>
            <td style={{ padding: "8px 12px", color: "#444", fontSize: "12px" }}>
              Submitting to: <strong>{title}</strong>
            </td>
          </tr>
          <tr>
            <td>
              <form onSubmit={handleCategorySubmit} noValidate data-ftdp-ignore="true">
                <table border={0}>
                  <tbody>
                    <tr>
                      <td>type</td>
                      <td>
                        <div
                          role="radiogroup"
                          aria-label="Submission type"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 12,
                            fontSize: "12px",
                            color: "#222",
                          }}
                        >
                          {(
                            [
                              { id: "story", label: "Story" },
                              { id: "ask", label: `Ask ${title}` },
                              { id: "show", label: `Show ${title}` },
                            ] as const
                          ).map((opt) => (
                            <label
                              key={opt.id}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="radio"
                                name="postType"
                                value={opt.id}
                                checked={submitPostType === opt.id}
                                onChange={() => setSubmitPostType(opt.id)}
                              />
                              <span>{opt.label}</span>
                            </label>
                          ))}
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <label htmlFor="title">title</label>
                      </td>
                      <td>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: 12,
                            flexWrap: "wrap",
                            maxWidth: "720px",
                          }}
                        >
                          <input
                            type="text"
                            name="title"
                            id="title"
                            value={submitTitleDraft}
                            placeholder={
                              submitPostType === "ask"
                                ? `Ask ${title}: ...`
                                : submitPostType === "show"
                                  ? `Show ${title}: ...`
                                  : undefined
                            }
                            autoComplete="off"
                            style={{ minWidth: "240px", flex: "1 1 200px", maxWidth: "100%" }}
                            onChange={(e) => setSubmitTitleDraft(e.currentTarget.value)}
                          />
                          <Suspense fallback={<span style={{ fontSize: 12, color: "#666" }}>…</span>}>
                            <SubmitEmojiRow
                              value={submitEmoji}
                              onChange={setSubmitEmoji}
                              titleHint={submitTitleDraft}
                            />
                          </Suspense>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <label htmlFor="url">url</label>
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <input
                            type="text"
                            name="url"
                            id="url"
                            size={50}
                            value={submitUrlDraft}
                            onChange={(e) => {
                              setSubmitUrlDraft(e.currentTarget.value);
                              if (duplicateItem) setDuplicateItem(null);
                              if (urlMetaNotice) setUrlMetaNotice(null);
                            }}
                            onBlur={() => {
                              if (submitUrlDraft.trim()) {
                                void inspectSubmitUrl(submitUrlDraft, !submitTitleDraft.trim(), true);
                              }
                            }}
                            style={{ width: "90%", maxWidth: "414px" }}
                            placeholder="https://..."
                          />
                          <button
                            type="button"
                            disabled={fetchingTitle || !submitUrlDraft.trim()}
                            onClick={() => void inspectSubmitUrl(submitUrlDraft, true, false)}
                            style={{ fontSize: "11px", padding: "2px 8px", cursor: "pointer" }}
                          >
                            {fetchingTitle ? "Fetching..." : "Fetch title"}
                          </button>
                        </div>
                        {urlMetaNotice ? (
                          <div style={{ fontSize: "11px", color: "#666", marginTop: 4 }}>
                            {urlMetaNotice}
                          </div>
                        ) : null}
                        {duplicateItem ? (
                          <div style={{ marginTop: 4, fontSize: "11px", color: "#555" }}>
                            Already submitted:{" "}
                            <Link
                              to={itemThreadHref(
                                pathPrefixForCategoryKey(duplicateItem.category || "Crypto"),
                                duplicateItem.id,
                              )}
                              onClick={() =>
                                primeItemThreadNavigation(
                                  pathPrefixForCategoryKey(duplicateItem.category || "Crypto"),
                                  duplicateItem.category || "Crypto",
                                  duplicateItem.id,
                                )
                              }
                              style={{ textDecoration: "underline", color: "#000" }}
                            >
                              {duplicateItem.title}
                            </Link>
                            {typeof duplicateItem.points === "number"
                              ? ` (${duplicateItem.points} ${duplicateItem.points === 1 ? "point" : "points"})`
                              : ""}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <label htmlFor="body">text</label>
                      </td>
                      <td>
                        <textarea name="text" rows={4} cols={49} id="body" />
                        <div style={{ fontSize: "10.5px", color: "#828282", marginTop: 4 }}>
                          {submitPostType === "ask"
                            ? `Leave url blank to start a discussion on ${title} (auto-prefixed with "Ask ${title}:").`
                            : submitPostType === "show"
                              ? `Share something you built or created with ${title} (auto-prefixed with "Show ${title}:").`
                              : `Leave url blank to submit a question for Ask ${title}, or choose Show ${title} to share something you made.`}
                        </div>
                      </td>
                    </tr>
                    {showBountyForm ? (
                      <tr>
                        <td>
                          <label htmlFor="bounty-amount">bounty</label>
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span style={{ fontSize: "12px", color: "#444" }}>$</span>
                            <input
                              id="bounty-amount"
                              type="number"
                              min="0.01"
                              max="100000"
                              step="any"
                              value={bountyAmountDraft}
                              onChange={(e) => setBountyAmountDraft(e.currentTarget.value)}
                              placeholder="amount"
                              style={{ width: "96px" }}
                              aria-label="Optional USDC bounty amount"
                            />
                            <span style={{ fontSize: "11px", fontWeight: 600, color: "#333" }}>USDC</span>
                            <span style={{ fontSize: "10px", color: "#828282" }}>
                              optional USDC reward ($0.01 – $100,000)
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    <tr>
                      <td />
                      <td>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                          <button type="submit" disabled={submitting}>
                            {submitting ? "Submitting..." : "Submit"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowBountyForm((open) => {
                                if (open) setBountyAmountDraft("");
                                return !open;
                              });
                            }}
                            title={showBountyForm ? "Hide bounty option" : "Add optional USDC bounty"}
                            aria-label="Toggle optional USDC bounty"
                            aria-expanded={showBountyForm}
                            style={{
                              background: "none",
                              border: "none",
                              padding: "0 2px",
                              fontSize: "15px",
                              lineHeight: 1,
                              cursor: "pointer",
                              opacity: showBountyForm ? 1 : 0.75,
                            }}
                          >
                            💰
                          </button>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </form>
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "comments" ? (
      <table cellPadding={0} cellSpacing={0}>
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <Suspense fallback={<div style={{ padding: "12px 8px", fontSize: "12px", color: "#666" }}>Loading comments...</div>}>
                <CommentsPage
                  key={`${categoryKey}-${pathPrefix}`}
                  categoryKey={categoryKey}
                  pathPrefix={pathPrefix}
                />
              </Suspense>
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "jobs" ? (
      <table cellPadding={0} cellSpacing={0}>
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <Suspense fallback={<div style={{ padding: "12px 8px", fontSize: "12px", color: "#666" }}>Loading jobs...</div>}>
                <CategoryJobsFeed key={categoryKey} categoryKey={categoryKey} pathPrefix={pathPrefix} />
              </Suspense>
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "job-submit" ? (
      <table cellPadding={0} cellSpacing={0}>
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <Suspense fallback={<div style={{ padding: "12px 8px", fontSize: "12px", color: "#666" }}>Loading...</div>}>
                <CategoryJobSubmitForm
                  pathPrefix={pathPrefix}
                  categoryKey={categoryKey}
                  instanceTitle={title}
                />
              </Suspense>
            </td>
          </tr>
        </tbody>
      </table>
    ) : (
      <table cellPadding={0} cellSpacing={0} width="100%">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <CategoryItemsFeed
                key={`${categoryKey}-${feedMode ?? "main"}`}
                categoryKey={categoryKey}
                mode={feedMode ?? "main"}
                pathPrefix={pathPrefix}
              />
            </td>
          </tr>
        </tbody>
      </table>
    );

  return (
    <HnPageShell
      wrapperClassName="category-instance-page"
      accentColor={accent}
      pathPrefix={pathPrefix}
      pageHeading={view === "main" ? title : `${title} — ${view}`}
      navLeft={<CategoryNavLinks pathPrefix={pathPrefix} title={title} enablePrefetch />}
      navMid={
        <Suspense fallback={null}>
          <BoardPrizePoolBar categoryKey={categoryKey} boardTitle={title} />
        </Suspense>
      }
      pageSpaceHeight={5}
      footerMode="category-search"
    >
      {body}
    </HnPageShell>
  );
}
