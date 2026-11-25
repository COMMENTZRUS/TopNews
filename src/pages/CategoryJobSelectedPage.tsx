import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import HeaderMain from "./header";
import { getApiBase } from "../lib/apiBase";
import {
  hubBarBackground,
  matchCategoryJobsSelectedPath,
  type CategoryInstanceDef,
} from "../lib/categoryInstances";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";

const DegenCategoryBanner = lazy(() =>
  import("../components/DegenCategoryBanner").then((m) => ({ default: m.DegenCategoryBanner })),
);
const DenizenCategoryBanner = lazy(() =>
  import("../components/DenizenCategoryBanner").then((m) => ({ default: m.DenizenCategoryBanner })),
);

const NAV: { seg: string; label: string }[] = [
  { seg: "new", label: "new" },
  { seg: "comments", label: "comments" },
  { seg: "ask", label: "ask" },
  { seg: "show", label: "show" },
  { seg: "jobs", label: "jobs" },
  { seg: "submit", label: "submit" },
];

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
  const showDenizenCategoryBanner = pathPrefix.startsWith("/denizen");
  const showDegenCategoryBanner = pathPrefix.startsWith("/degen");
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
        const res = await fetch(`${getApiBase()}/jobs/${encodeURIComponent(selectedJobId)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as JobDetail | null;
          if (!controller.signal.aborted) setJob(data);
        }
      } catch {
        /* ignore */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const safeUrl = safeExternalHref(job?.url);
  const domain = safeUrl ? stripToDomain(safeUrl) : "";

  return (
    <div id="root">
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
        <table id="hnmain" cellPadding={0} cellSpacing={0} width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: hubBarBackground(accent) }}>
                <table cellPadding={0} cellSpacing={0} width="100%" style={{ padding: "2px" }}>
                  <tbody>
                    <tr>
                      <td style={{ lineHeight: "12pt", height: "18px" }}>
                        <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to={pathPrefix}>
                              {title}
                            </Link>{" "}
                          </b>
                          {NAV.map((n, idx) => (
                            <span key={n.seg}>
                              {idx > 0 ? " | " : ""}
                              <Link
                                to={`${pathPrefix}/${n.seg}`}
                                style={{ color: "white" }}
                                rel={n.seg === "submit" ? "nofollow" : undefined}
                              >
                                {n.label}
                              </Link>
                            </span>
                          ))}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", paddingRight: "4px" }}>
                        <span className="pagetop" style={{ color: "white", display: "block" }}>
                          <HeaderMain />
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr id="pagespace" style={{ height: "10px" }} />
            <tr>
              <td style={{ padding: "8px 16px" }}>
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
              </td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing={0} cellPadding={1}>
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: hubBarBackground(accent) }} />
                    </tr>
                  </tbody>
                </table>
                <br />
                <center style={{ fontSize: "8px" }}>
                  The MIT License (MIT) · Copyright (c) 2024 Y Combinator Hacker News
                </center>
              </td>
            </tr>
          </tbody>
        </table>
      </center>
    </div>
  );
}
