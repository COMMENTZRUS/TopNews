import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy, useViewerSession } from "../assets/providers/authBridge";
import CategoryItemsFeed from "../components/category/CategoryItemsFeed";
import { getApiBase } from "../lib/apiBase";
import { invalidateAllCachedFeeds, prefetchCategoryRoute } from "../lib/feedPrefetch";
import {
  hubBarBackground,
  matchCategoryInstance,
  pathPrefixForCategoryKey,
  type CategoryView,
} from "../lib/categoryInstances";
import { itemThreadHref, primeItemThreadNavigation } from "../lib/itemThreadPath";
import { DEFAULT_ITEM_EMOJI } from "../lib/submitEmojis";

const CategoryJobSubmitForm = lazy(() => import("../components/category/CategoryJobSubmitForm"));
const CategoryJobsFeed = lazy(() => import("../components/category/CategoryJobsFeed"));
const HubCategoryCommentItems = lazy(() => import("../components/hub/HubCategoryCommentItems"));
const BoardPrizePoolBar = lazy(() => import("../components/category/BoardPrizePoolBar"));
const SubmitEmojiRow = lazy(() =>
  import("../components/SubmitEmojiRow").then((m) => ({ default: m.SubmitEmojiRow })),
);
const DenizenCategoryBanner = lazy(() =>
  import("../components/DenizenCategoryBanner").then((m) => ({
    default: m.DenizenCategoryBanner,
  })),
);
const DegenCategoryBanner = lazy(() =>
  import("../components/DegenCategoryBanner").then((m) => ({
    default: m.DegenCategoryBanner,
  })),
);

const SUBNAV: CategoryView[] = ["new", "comments", "ask", "show", "jobs", "submit"];

type DuplicateItemHit = {
  id: string;
  title: string;
  category?: string;
  points?: number;
};

export default function CategoryInstancePage() {
  const { login, authenticated, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [submitEmoji, setSubmitEmoji] = useState(DEFAULT_ITEM_EMOJI);
  const [submitTitleDraft, setSubmitTitleDraft] = useState("");
  const [submitUrlDraft, setSubmitUrlDraft] = useState("");
  const [fetchingTitle, setFetchingTitle] = useState(false);
  const [urlMetaNotice, setUrlMetaNotice] = useState<string | null>(null);
  const [duplicateItem, setDuplicateItem] = useState<DuplicateItemHit | null>(null);
  const [showBountyForm, setShowBountyForm] = useState(false);
  const [bountyAmountDraft, setBountyAmountDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const inspectSubmitUrl = async (rawUrl: string, shouldFetchTitle: boolean) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setDuplicateItem(null);
      setUrlMetaNotice(null);
      return;
    }
    if (!/^https?:\/\/\S+/i.test(trimmed)) {
      if (shouldFetchTitle) setUrlMetaNotice("Enter a full http:// or https:// URL first.");
      setDuplicateItem(null);
      return;
    }

    if (shouldFetchTitle) setFetchingTitle(true);
    setUrlMetaNotice(null);
    try {
      const token = authenticated ? await getAccessToken() : null;
      const params = new URLSearchParams({
        url: trimmed,
        fetchTitle: shouldFetchTitle ? "1" : "0",
      });
      const res = await fetch(`${getApiBase()}/items/url-meta?${params.toString()}`, {
        method: "GET",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        if (shouldFetchTitle) {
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
      if (shouldFetchTitle) setUrlMetaNotice("Could not reach URL metadata service.");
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
    return (
      <div className="category-unknown" style={{ padding: 24, fontFamily: "sans-serif" }}>
        Unknown category instance for <code>{pathname}</code>
      </div>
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
    const submitTitle = String(formData.get("title") || "").trim();
    const submitUrl = String(formData.get("url") || "").trim();
    const submitText = String(formData.get("text") || "").trim();

    if (!submitTitle) {
      alert("Title is required.");
      return;
    }

    const parsedBounty =
      showBountyForm && bountyAmountDraft.trim() ? Number(bountyAmountDraft.trim()) : 0;
    if (
      showBountyForm &&
      bountyAmountDraft.trim() &&
      (!Number.isFinite(parsedBounty) || parsedBounty <= 0)
    ) {
      alert("Bounty amount must be a positive number.");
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
      const response = await fetch(`${getApiBase()}/items`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let details = "";
        try {
          const err = await response.json();
          details = String(err?.message || "");
        } catch {
          details = "";
        }
        alert(
          details
            ? `Submit failed: ${details}`
            : "Submit failed. Please try again.",
        );
        return;
      }

      setSubmitTitleDraft("");
      setSubmitUrlDraft("");
      setDuplicateItem(null);
      setUrlMetaNotice(null);
      setShowBountyForm(false);
      setBountyAmountDraft("");
      invalidateAllCachedFeeds();
      navigate(pathPrefix);
    } finally {
      setSubmitting(false);
    }
  };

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
              <form onSubmit={handleCategorySubmit} noValidate>
                <table border={0}>
                  <tbody>
                    <tr>
                      <td>title</td>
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
                      <td>url</td>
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
                                void inspectSubmitUrl(submitUrlDraft, !submitTitleDraft.trim());
                              }
                            }}
                            style={{ width: "90%", maxWidth: "414px" }}
                            placeholder="https://..."
                          />
                          <button
                            type="button"
                            disabled={fetchingTitle || !submitUrlDraft.trim()}
                            onClick={() => void inspectSubmitUrl(submitUrlDraft, true)}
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
                              ? ` (${duplicateItem.points} points)`
                              : ""}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                    <tr>
                      <td>text</td>
                      <td>
                        <textarea name="text" rows={4} cols={49} id="body" />
                      </td>
                    </tr>
                    {showBountyForm ? (
                      <tr>
                        <td>bounty</td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span style={{ fontSize: "12px", color: "#444" }}>$</span>
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              value={bountyAmountDraft}
                              onChange={(e) => setBountyAmountDraft(e.currentTarget.value)}
                              placeholder="amount"
                              style={{ width: "96px" }}
                              aria-label="Optional USDC bounty amount"
                            />
                            <span style={{ fontSize: "11px", fontWeight: 600, color: "#333" }}>USDC</span>
                            <span style={{ fontSize: "10px", color: "#828282" }}>
                              optional USDC reward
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
      <table cellPadding="0" cellSpacing="0">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <Suspense fallback={<div style={{ padding: "12px 8px", fontSize: "12px", color: "#666" }}>Loading comments...</div>}>
                <HubCategoryCommentItems feedKey={categoryKey} pathPrefix={pathPrefix} />
              </Suspense>
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "jobs" ? (
      <table cellPadding="0" cellSpacing="0">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <Suspense fallback={<div style={{ padding: "12px 8px", fontSize: "12px", color: "#666" }}>Loading jobs...</div>}>
                <CategoryJobsFeed categoryKey={categoryKey} pathPrefix={pathPrefix} />
              </Suspense>
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "job-submit" ? (
      <table cellPadding="0" cellSpacing="0">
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
    ) : view === "new" ? (
      <table cellPadding="0" cellSpacing="0" width="100%">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <CategoryItemsFeed categoryKey={categoryKey} mode="newest" pathPrefix={pathPrefix} />
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "ask" ? (
      <table cellPadding="0" cellSpacing="0" width="100%">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <CategoryItemsFeed categoryKey={categoryKey} mode="ask" pathPrefix={pathPrefix} />
            </td>
          </tr>
        </tbody>
      </table>
    ) : view === "show" ? (
      <table cellPadding="0" cellSpacing="0" width="100%">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <CategoryItemsFeed categoryKey={categoryKey} mode="show" pathPrefix={pathPrefix} />
            </td>
          </tr>
        </tbody>
      </table>
    ) : (
      <table cellPadding="0" cellSpacing="0" width="100%">
        <tbody>
          <tr>
            <td style={{ paddingLeft: "8px", paddingRight: "8px" }}>
              <CategoryItemsFeed categoryKey={categoryKey} mode="main" pathPrefix={pathPrefix} />
            </td>
          </tr>
        </tbody>
      </table>
    );

  const showDenizenCategoryBanner = pathPrefix.startsWith("/denizen");
  const showDegenCategoryBanner = pathPrefix.startsWith("/degen");

  return (
    <div className="category-instance-page">
      <center>
        {showDenizenCategoryBanner ? (
          <Suspense fallback={null}>
            <DenizenCategoryBanner />
          </Suspense>
        ) : null}
        {showDegenCategoryBanner ? (
          <Suspense fallback={null}>
            <DegenCategoryBanner />
          </Suspense>
        ) : null}
        <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: hubBarBackground(accent) }}>
                <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                  <tbody>
                    <tr>
                      <td className="tn-header-bar-left" style={{ lineHeight: "12pt", height: "18px" }}>
                        <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to={pathPrefix}>
                              {title}
                            </Link>{" "}
                          </b>
                          {SUBNAV.map((item, idx) => (
                            <span key={item}>
                              {idx > 0 ? " | " : ""}
                              <Link
                                to={`${pathPrefix}/${item}`}
                                style={{ color: "white" }}
                                rel={item === "submit" ? "nofollow" : undefined}
                                onPointerEnter={() => {
                                  if (item === "new" || item === "ask" || item === "show") {
                                    prefetchCategoryRoute(`${pathPrefix}/${item}`);
                                  }
                                }}
                                onFocus={() => {
                                  if (item === "new" || item === "ask" || item === "show") {
                                    prefetchCategoryRoute(`${pathPrefix}/${item}`);
                                  }
                                }}
                              >
                                {item}
                              </Link>
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="tn-header-bar-mid">
                        <Suspense fallback={null}>
                          <BoardPrizePoolBar categoryKey={categoryKey} boardTitle={title} />
                        </Suspense>
                      </td>
                      <td className="tn-header-bar-right" style={{ textAlign: "right", paddingRight: "4px" }}>
                        <span className="pagetop" style={{ color: "white", display: "block" }}>
                          <div id="log" style={{ cursor: "pointer" }} />
                          <HeaderMain />
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr id="pagespace" style={{ height: "5px" }} />
            <tr>
              <td>{body}</td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing="0" cellPadding="1">
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: hubBarBackground(accent) }} />
                    </tr>
                  </tbody>
                </table>
                <br />
                <center style={{ fontSize: "11px", color: "#828282", marginBottom: "10px" }}>
                  <Link to="/top" style={{ color: "#828282" }}>
                    Top Today
                  </Link>
                  {" | "}
                  <Link to="/leaders" style={{ color: "#828282" }}>
                    Leaders
                  </Link>
                  {" | "}
                  <Link to="/pools" style={{ color: "#828282" }}>
                    Prize Pools
                  </Link>
                  {" | "}
                  <Link to="/search" style={{ color: "#828282" }}>
                    Search
                  </Link>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const input = e.currentTarget.elements.namedItem("q") as HTMLInputElement | null;
                      const q = input?.value.trim() || "";
                      if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
                    }}
                    style={{ marginTop: "6px" }}
                  >
                    <span style={{ marginRight: "6px" }}>Search:</span>
                    <input
                      type="search"
                      name="q"
                      size={18}
                      style={{ fontSize: "11px", padding: "2px 4px" }}
                      aria-label="Search TopNews"
                    />
                  </form>
                </center>
                <center
                  style={{
                    fontSize: "8px",
                    paddingLeft: "8px",
                    paddingRight: "8px",
                  }}
                >
                  The MIT License (MIT)
                  <br />
                  Copyright (c) 2024 Y Combinator Hacker News
                  <br />
                  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
                  associated documentation files (the &quot;Software&quot;), to deal in the Software without
                  restriction, including without limitation the rights to use, copy, modify, merge, publish,
                  distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software
                  is furnished to do so, subject to the following conditions:
                  <br />
                  The above copyright notice and this permission notice shall be included in all copies or substantial
                  portions of the Software.
                  <br />
                  THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
                  INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
                  NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR
                  OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
                  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
                  <br />
                </center>
              </td>
            </tr>
          </tbody>
        </table>
      </center>
    </div>
  );
}
