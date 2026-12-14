import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractErrorMessage, isAbortError } from "../lib/apiClient";
import { safeExternalHref } from "../lib/safeUrl";

interface UnifiedComment {
  source: string;
  id: string;
  body: string;
  createdAt: string;
  score: number;
  threadTitle: string;
  threadUrl: string | null;
}

function CryptoUserComments() {
  const { ready, user, authenticated, login, getAccessToken } = usePrivy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>("Your unified comments");
  const [comments, setComments] = useState<UnifiedComment[]>([]);

  useEffect(() => {
    if (!ready && !authenticated) {
      setLoading(true);
      return;
    }
    if (!authenticated || !user?.id) {
      setComments([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const accessToken = await getAccessToken?.();
        const res = await apiFetch(
          `/users/find/privy/${encodeURIComponent(String(user.id))}/comments/unified`,
          { token: accessToken, signal: controller.signal },
        );
        if (!res.ok) {
          throw new Error(`Failed to load comments (${res.status})`);
        }
        const payload = (await res.json()) as {
          topnews?: { username?: string };
          commentProtocol?: { username?: string };
          merged?: UnifiedComment[];
        };
        if (controller.signal.aborted) return;
        const displayName =
          payload?.topnews?.username ||
          payload?.commentProtocol?.username ||
          "Your";
        setUserName(`${displayName}'s comments (TopNews + Comment Protocol)`);
        setComments(Array.isArray(payload?.merged) ? payload.merged : []);
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setError(extractErrorMessage(err, "Failed to load comments"));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [ready, authenticated, getAccessToken, user?.id]);

  return (
    <HnPageShell
      accentColor="#053eff"
      navLeft={<CategoryNavLinks pathPrefix="/crypto" title="Crypto" />}
      pageSpaceHeight={10}
      contentStyle={{ padding: "8px 16px" }}
      footerMode="full"
    >
      <div style={{ marginLeft: "16px", marginBottom: "10px", fontWeight: 600 }} id="nameContainer">
        {userName}
      </div>
      <div id="container" style={{ paddingLeft: "8px", paddingRight: "8px", marginLeft: "8px" }}>
        {ready && !authenticated ? (
          <div>
            <p style={{ margin: "0 0 8px", color: "#555" }}>Sign in to view your comments.</p>
            <button type="button" onClick={login} style={{ cursor: "pointer" }}>
              Sign In
            </button>
          </div>
        ) : loading ? (
          <div>Loading comments...</div>
        ) : error ? (
          <div style={{ color: "#c00" }}>{error}</div>
        ) : comments.length === 0 ? (
          <div>No comments yet.</div>
        ) : (
          comments.map((comment) => {
            const rawUrl = comment.threadUrl?.trim() || "";
            const isRelativePath = /^\/(?![/\\])/.test(rawUrl);
            const isInternalTopNews = comment.source === "topnews" && isRelativePath;
            const externalHref =
              !isInternalTopNews && rawUrl
                ? isRelativePath && comment.source === "commentprotocol"
                  ? `https://commentprotocol.com${rawUrl}`
                  : safeExternalHref(rawUrl)
                : undefined;

            return (
              <div key={`${comment.source}-${comment.id}`} style={{ marginBottom: "14px" }}>
                <div style={{ fontSize: "12px", color: "#666" }}>
                  [{comment.source}] {new Date(comment.createdAt).toLocaleString()} | {comment.score}{" "}
                  points
                </div>
                <div style={{ marginTop: "2px" }}>{comment.body}</div>
                {isInternalTopNews ? (
                  <div style={{ fontSize: "12px", marginTop: "2px" }}>
                    <Link to={rawUrl}>{comment.threadTitle || "context"}</Link>
                  </div>
                ) : externalHref ? (
                  <div style={{ fontSize: "12px", marginTop: "2px" }}>
                    <a
                      href={externalHref}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                    >
                      {comment.threadTitle || "context"}
                    </a>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </HnPageShell>
  );
}

export default CryptoUserComments;
