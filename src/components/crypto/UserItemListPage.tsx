import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError, fetchByIdsChunked, isAbortError } from "../../lib/apiClient";
import { itemThreadHref, pathPrefixForCategoryKey, primeItemThreadNavigation } from "../../lib/itemThreadPath";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";
import { HnPageShell, TopNewsBoardNavLinks } from "../layout/HnPageShell";

export type UserItemListMode = "submissions" | "votes" | "jobs";

interface ListItemRow {
  _id?: string;
  id?: string;
  title?: string;
  url?: string;
  points?: number;
  author?: string;
  category?: string;
  createdAt?: string;
}

const MODE_CONFIG: Record<
  UserItemListMode,
  {
    defaultHeading: string;
    loadingText: string;
    emptyText: string;
    signInText: string;
    findPath: string;
    findBodyKey: string;
    userField: "submissions" | "upvotedSubmissions" | "jobs";
    requiresAuth: boolean;
  }
> = {
  submissions: {
    defaultHeading: "Submissions",
    loadingText: "Loading submissions...",
    emptyText: "No submissions found.",
    signInText: "No user selected.",
    findPath: "/items/items/findbyIds",
    findBodyKey: "items",
    userField: "submissions",
    requiresAuth: false,
  },
  votes: {
    defaultHeading: "Upvoted Submissions",
    loadingText: "Loading votes...",
    emptyText: "No upvoted items yet.",
    signInText: "Sign in to view your upvoted submissions.",
    findPath: "/items/items/findbyIds",
    findBodyKey: "items",
    userField: "upvotedSubmissions",
    requiresAuth: true,
  },
  jobs: {
    defaultHeading: "Your Job Listings",
    loadingText: "Loading job listings...",
    emptyText: "No job listings yet.",
    signInText: "Sign in to view your job listings.",
    findPath: "/jobs/jobs/findbyIds",
    findBodyKey: "jobs",
    userField: "jobs",
    requiresAuth: true,
  },
};

export function UserItemListPage({ mode }: { mode: UserItemListMode }) {
  const cfg = MODE_CONFIG[mode];
  const { ready, authenticated, login, getAccessToken } = usePrivy();
  const { username: viewerUsername, usernameLoading } = useViewerSession();
  const [searchParams] = useSearchParams();
  const queryUser = (searchParams.get("user") || "").trim();
  // M-14: Prefer explicit `?user=`, then active `useViewerSession().username` (never dead
  // `localStorage.getItem("username")`), falling back to `SelectedUser` only when signed out.
  const selectedUser =
    mode === "submissions"
      ? queryUser || viewerUsername || localStorage.getItem("SelectedUser") || ""
      : "";

  const [items, setItems] = useState<ListItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cfg.requiresAuth && !ready && !authenticated) {
      setLoading(true);
      return;
    }
    if (cfg.requiresAuth && !authenticated) {
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }
    if (!cfg.requiresAuth && !selectedUser && authenticated && usernameLoading) {
      setLoading(true);
      return;
    }
    if (!cfg.requiresAuth && !selectedUser) {
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        if (cfg.requiresAuth && !token) {
          if (!controller.signal.aborted) {
            setItems([]);
            setLoading(false);
          }
          return;
        }

        const userUrl = cfg.requiresAuth
          ? "/users/me"
          : `/users/findProtected/${encodeURIComponent(selectedUser)}`;
        const userRes = await apiFetch(userUrl, {
          token,
          signal: controller.signal,
        });
        if (!userRes.ok) {
          throw new Error(await extractApiError(userRes, `Failed to load user (${userRes.status})`));
        }
        const userDoc = (await userRes.json().catch(() => null)) as Record<string, unknown> | null;
        const rawIds = userDoc?.[cfg.userField];
        const ids = Array.isArray(rawIds) ? rawIds.map((x) => String(x ?? "")) : [];
        if (ids.length === 0) {
          if (!controller.signal.aborted) setItems([]);
          return;
        }

        const data = await fetchByIdsChunked<ListItemRow>({
          path: cfg.findPath,
          bodyKey: cfg.findBodyKey,
          ids,
          token,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setItems(data);
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load list.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [authenticated, cfg.findBodyKey, cfg.findPath, cfg.requiresAuth, cfg.userField, getAccessToken, ready, selectedUser, usernameLoading]);

  const heading =
    mode === "submissions" && selectedUser
      ? `${selectedUser}'s Submissions`
      : cfg.defaultHeading;

  return (
    <HnPageShell
      accentColor="grey"
      navLeft={<TopNewsBoardNavLinks />}
      pageHeading={heading}
      pageSpaceHeight={10}
      contentStyle={{ padding: "8px 16px" }}
      footerMode="compact"
    >
      <div style={{ marginBottom: "10px", fontWeight: 600 }}>{heading}</div>
      {cfg.requiresAuth && ready && !authenticated ? (
        <div>
          <p style={{ margin: "0 0 8px", color: "#555" }}>{cfg.signInText}</p>
          <button type="button" onClick={login} style={{ cursor: "pointer" }}>
            Sign In
          </button>
        </div>
      ) : loading ? (
        <div>{cfg.loadingText}</div>
      ) : error ? (
        <div style={{ color: "#c00" }}>{error}</div>
      ) : items.length === 0 ? (
        <div>{cfg.emptyText}</div>
      ) : (
        items.map((item, idx) => {
          const rowId = String(item._id ?? item.id ?? idx);
          const safeUrl = safeExternalHref(item.url);
          const domain = safeUrl ? stripToDomain(safeUrl) : "";
          const cat = item.category ?? "Crypto";
          const prefix = pathPrefixForCategoryKey(cat);
          const isJob = mode === "jobs";
          return (
            <div key={rowId} style={{ marginBottom: "10px" }}>
              <div>
                {idx + 1}.{" "}
                {safeUrl ? (
                  <a href={safeUrl} rel="noopener noreferrer nofollow ugc" style={{ color: "black" }}>
                    {item.title}
                  </a>
                ) : isJob ? (
                  <Link
                    to={`${prefix}/jobs-selected`}
                    onClick={() => localStorage.setItem("selectedJob", rowId)}
                    style={{ color: "black" }}
                  >
                    {item.title}
                  </Link>
                ) : (
                  <Link
                    to={itemThreadHref(prefix, rowId)}
                    onClick={() => primeItemThreadNavigation(prefix, cat, rowId)}
                    style={{ color: "black" }}
                  >
                    {item.title}
                  </Link>
                )}{" "}
                <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
              </div>
              <div className="subline" style={{ fontSize: "10px", marginLeft: "18px" }}>
                {isJob ? (
                  timeSince(item.createdAt)
                ) : (
                  <>
                    {item.points ?? 0} {(item.points ?? 0) === 1 ? "point" : "points"} | {timeSince(item.createdAt)} |{" "}
                    <Link
                      to={itemThreadHref(prefix, rowId)}
                      onClick={() => primeItemThreadNavigation(prefix, cat, rowId)}
                    >
                      comments
                    </Link>
                  </>
                )}
              </div>
            </div>
          );
        })
      )}
    </HnPageShell>
  );
}
