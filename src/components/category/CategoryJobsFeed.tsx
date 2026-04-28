import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiBase } from "../../lib/apiBase";

type Props = { categoryKey: string; pathPrefix: string };

const timeSince = (date: Date) => {
  const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
  let interval = seconds / 31536000;
  if (interval > 1) return `${Math.floor(interval)} years ago`;
  interval = seconds / 2592000;
  if (interval > 1) return `${Math.floor(interval)} months ago`;
  interval = seconds / 86400;
  if (interval > 1) return `${Math.floor(interval)} days ago`;
  interval = seconds / 3600;
  if (interval > 1) return `${Math.floor(interval)} hours ago`;
  interval = seconds / 60;
  if (interval > 1) return `${Math.floor(interval)} minutes ago`;
  return `${Math.floor(seconds)} seconds ago`;
};

const stripToDomain = (url: string) => {
  if (!url) return "";
  try {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const hostname = new URL(normalized).hostname;
    const domain = hostname.replace(/^www\./, "");
    const parts = domain.split(".");
    return parts.length >= 2 ? parts.slice(-2).join(".") : domain;
  } catch {
    return "";
  }
};

const CategoryJobsFeed: React.FC<Props> = ({ categoryKey, pathPrefix }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [jobs, setJobs] = useState<any[]>([]);
  const [currentPage, setCurrentPage] = useState(0);

  useEffect(() => {
    setCurrentPage(0);
  }, [categoryKey]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`${getApiBase()}/jobs/jobs/newest/pages/cat`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageNumber: currentPage, cat: categoryKey }),
        });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        if (!cancelled) setJobs(data || []);
      } catch (e) {
        console.error(e);
        if (!cancelled) setJobs([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [categoryKey, currentPage]);

  const deleteJob = async (id: string) => {
    try {
      const response = await fetch(`${getApiBase()}/jobs/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      if (response.ok) {
        setJobs((prev) => prev.filter((j) => j._id !== id));
      }
    } catch (e) {
      console.error(e);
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
          {jobs.map((job, index) => (
            <React.Fragment key={job._id}>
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
                    <a style={{ color: "black" }} href={job.url}>
                      {job.title}
                    </a>
                    <span className="sitebit comhead">
                      {job.url && stripToDomain(job.url) && `(${stripToDomain(job.url)})`}
                    </span>
                  </span>
                </td>
              </tr>
              <tr>
                <td colSpan={2}>
                  <span className="subline" style={{ marginLeft: "36px", fontSize: "10px" }}>
                    <span className="age" title={job.createdAt}>
                      {timeSince(new Date(job.createdAt))}
                    </span>{" "}
                    <a
                      onClick={() => deleteJob(job._id)}
                      style={{ cursor: "pointer", visibility: "visible" }}
                    >
                      |{" "}
                      {job.author === localStorage.getItem("username") ? "delete?" : "flag?"}
                    </a>
                  </span>
                </td>
              </tr>
            </React.Fragment>
          ))}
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
