import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { CategoryNavLinks, HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, isAbortError } from "../lib/apiClient";
import { matchCategoryJobsSelectedPath, type CategoryInstanceDef } from "../lib/categoryInstances";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";

interface JobDetail {
  _id?: string;
  id?: string;
  title: string;
  url?: string;
  text?: string;
  author?: string;
  createdAt?: string;
}

export default function CategoryJobSelectedPage() {
  const { pathname } = useLocation();
  const def = useMemo(() => matchCategoryJobsSelectedPath(pathname), [pathname]);

  useEffect(() => {
    if (def) {
      localStorage.setItem("tnCommentCategory", def.categoryKey);
      localStorage.setItem("tnItemPathPrefix", def.pathPrefix);
    }
  }, [def]);

  if (!def) {
    return <Navigate to="/" replace />;
  }

  return <JobSelectedShell def={def} />;
}

function JobSelectedShell({ def }: { def: CategoryInstanceDef }) {
  const { title, accent, pathPrefix } = def;
  const { authenticated, getAccessToken } = usePrivy();
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const selectedJobId = localStorage.getItem("selectedJob") || localStorage.getItem("selectedItem");
    if (!selectedJobId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const token = authenticated ? await getAccessToken().catch(() => null) : null;
        const res = await apiFetch(`/jobs/${encodeURIComponent(selectedJobId)}`, {
          token,
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as JobDetail | null;
          if (!controller.signal.aborted) setJob(data);
        }
      } catch (err) {
        if (isAbortError(err)) return;
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  const safeUrl = safeExternalHref(job?.url);
  const domain = safeUrl ? stripToDomain(safeUrl) : "";

  return (
    <HnPageShell
      accentColor={accent}
      pathPrefix={pathPrefix}
      navLeft={<CategoryNavLinks pathPrefix={pathPrefix} title={title} />}
      pageSpaceHeight={10}
      contentStyle={{ padding: "8px 16px" }}
      footerMode="compact"
    >
      {loading ? (
        <div style={{ fontSize: 12, color: "#666" }}>Loading job...</div>
      ) : !job ? (
        <div style={{ fontSize: 12, color: "#666" }}>
          No job selected. <Link to={`${pathPrefix}/jobs`}>Back to jobs</Link>
        </div>
      ) : (
        <div>
          <div className="titleline">
            {safeUrl ? (
              <a href={safeUrl} rel="noopener noreferrer nofollow ugc" style={{ color: "black" }}>
                {job.title}
              </a>
            ) : (
              <span style={{ color: "black" }}>{job.title}</span>
            )}{" "}
            <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
          </div>
          <div className="subline" style={{ fontSize: "10px", marginTop: 4 }}>
            {job.author ? `by ${job.author} | ` : ""}
            {timeSince(job.createdAt)}
          </div>
          {job.text ? <p style={{ marginTop: 12 }}>{job.text}</p> : null}
        </div>
      )}
    </HnPageShell>
  );
}
