import React, { useEffect, useState } from "react";
import { SublineModerationLink } from "../ModerationAnchors";
import { Link } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { safeExternalHref, stripToDomain, timeSince } from "../../lib/safeUrl";

type Props = { categoryKey: string; pathPrefix: string };

interface JobItem {
  _id: string;
  id?: string;
  title: string;
  url?: string;
  author?: string;
  createdAt: string;
}

const CategoryJobsFeed: React.FC<Props> = ({ categoryKey, pathPrefix }) => {
  const { login, authenticated, getAccessToken } = usePrivy();
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [currentPage, setCurrentPage] = useState(0);

  useEffect(() => {
    setCurrentPage(0);
  }, [categoryKey]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const base = getApiBase();
      const params = new URLSearchParams({
        cat: categoryKey,
        page: String(currentPage),
      });
      try {
        const token =
          categoryKey === "a-rich-mans-news" && authenticated
            ? await getAccessToken()
            : null;
        const authHeaders: Record<string, string> = token
          ? { Authorization: `Bearer ${token}` }
          : {};
        let res = await fetch(`${base}/jobs/feed?${params.toString()}`, {
          method: "GET",
          headers: authHeaders,
          signal: controller.signal,
        });
        if (!res.ok) {
          res = await fetch(`${base}/jobs/jobs/newest/pages/cat`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", ...authHeaders },
            body: JSON.stringify({ pageNumber: currentPage, cat: categoryKey }),
            signal: controller.signal,
          });
        }
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as JobItem[];
        if (!controller.signal.aborted) setJobs(Array.isArray(data) ? data : []);
      } catch (e) {
        if ((e as { name?: string })?.name === "AbortError") return;
        console.error(e);
        if (!controller.signal.aborted) setJobs([]);
      }
    })();
    return () => controller.abort();
  }, [categoryKey, currentPage, authenticated, getAccessToken]);

  const deleteJob = async (id: string) => {
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const prev = jobs;
    setJobs((list) => list.filter((j) => j._id !== id));
    try {
      const response = await fetch(`${getApiBase()}/jobs/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) setJobs(prev);
    } catch (e) {
      console.error(e);
      setJobs(prev);
    }
  };

  return (
    <div>
      <div style={{ marginLeft: "8px", marginBottom: "10px", fontSize: "12px" }}>
        <Link to={`${pathPrefix}/job-submit`} style={{ textDecoration: "underline" }}>
          add job
        </Link>
      </div>
      <table id="container-new">
        <tbody style={{ display: "grid" }}>
          {jobs.map((job, index) => {
            const safeUrl = safeExternalHref(job.url);
            const domain = safeUrl ? stripToDomain(safeUrl) : "";
            return (
              <React.Fragment key={job._id ?? job.id ?? index}>
                <tr className="athing">
                  <td className="title">
                    <span
                      style={{
                        color: "black",
                        display: "flex",
                        gap: "5px",
                        marginTop: "5px",
                      }}
                      className="titleline"
                    >
                      <span style={{ color: "black", minWidth: "23px" }} className="rank">
                        {index + 1 + currentPage * 30}.
                      </span>
                      {safeUrl ? (
                        <a
                          style={{ color: "black" }}
                          href={safeUrl}
                          rel="noopener noreferrer nofollow ugc"
                        >
                          {job.title}
                        </a>
                      ) : (
                        <span style={{ color: "black" }}>{job.title}</span>
                      )}
                      <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <td colSpan={2}>
                    <span className="subline" style={{ marginLeft: "36px", fontSize: "10px" }}>
                      <span className="age" title={job.createdAt}>
                        {timeSince(job.createdAt)}
                      </span>{" "}
                      <SublineModerationLink
                        author={job.author}
                        onClick={() => void deleteJob(job._id)}
                      />
                    </span>
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      <div style={{ display: "flex", marginTop: "20px", marginLeft: "30px" }}>
        {currentPage > 0 ? (
          <div
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setCurrentPage((p) => p - 1)}
          >
            Back
          </div>
        ) : null}
        {jobs.length >= 30 ? (
          <div
            style={{ color: "#828282", marginLeft: "10px", cursor: "pointer" }}
            onClick={() => setCurrentPage((p) => p + 1)}
          >
            Next
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default CategoryJobsFeed;
