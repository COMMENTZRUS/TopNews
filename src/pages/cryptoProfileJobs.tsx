import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";
import { safeExternalHref, stripToDomain, timeSince } from "../lib/safeUrl";

interface JobItem {
  _id?: string;
  id?: string;
  title?: string;
  url?: string;
  createdAt?: string;
}

function CryptoProfileJobs() {
  const { authenticated, getAccessToken } = usePrivy();
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const meRes = await fetch(`${getApiBase()}/users/me`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!meRes.ok) return;
        const me = (await meRes.json()) as { jobs?: string[] } | null;
        const ids = Array.isArray(me?.jobs) ? me.jobs : [];
        if (ids.length === 0) return;

        const jobsRes = await fetch(`${getApiBase()}/jobs/jobs/findbyIds`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobs: ids }),
          signal: controller.signal,
        });
        if (jobsRes.ok) {
          const data = (await jobsRes.json()) as JobItem[];
          if (!controller.signal.aborted) setJobs(Array.isArray(data) ? data : []);
        }
      } catch {
        /* ignore */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  return (
    <div id="root">
      <center>
        <table id="hnmain" cellPadding="0" cellSpacing="0" width="85%" style={{ backgroundColor: "#f5f8f8" }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: "#053eff" }}>
                <table cellPadding="0" cellSpacing="0" width="100%" style={{ padding: "2px" }}>
                  <tbody>
                    <tr>
                      <td style={{ lineHeight: "12pt", height: "18px" }}>
                        <span className="pagetop" style={{ color: "white" }}>
                          <b className="hnname" style={{ color: "white" }}>
                            <Link style={{ color: "white", marginLeft: "3px" }} to="/crypto">Crypto</Link>{" "}
                          </b>
                          <Link to="/crypto/new" style={{ color: "white" }}>new</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/comments">comments</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/ask">ask</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/show">show</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/jobs">jobs</Link>{" | "}
                          <Link style={{ color: "white" }} to="/crypto/submit" rel="nofollow">submit</Link>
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
                <div style={{ marginBottom: "10px", fontWeight: 600 }}>Your Job Listings</div>
                {loading ? (
                  <div>Loading job listings...</div>
                ) : jobs.length === 0 ? (
                  <div>No job listings yet.</div>
                ) : (
                  jobs.map((job, idx) => {
                    const rowId = String(job._id ?? job.id ?? idx);
                    const safeUrl = safeExternalHref(job.url);
                    const domain = safeUrl ? stripToDomain(safeUrl) : "";
                    return (
                      <div key={rowId} style={{ marginBottom: "10px" }}>
                        <div>
                          {idx + 1}.{" "}
                          {safeUrl ? (
                            <a href={safeUrl} rel="noopener noreferrer nofollow ugc" style={{ color: "black" }}>
                              {job.title}
                            </a>
                          ) : (
                            <span style={{ color: "black" }}>{job.title}</span>
                          )}{" "}
                          <span className="sitebit comhead">{domain ? `(${domain})` : ""}</span>
                        </div>
                        <div className="subline" style={{ fontSize: "10px", marginLeft: "18px" }}>
                          {timeSince(job.createdAt)}
                        </div>
                      </div>
                    );
                  })
                )}
              </td>
            </tr>
            <tr>
              <td>
                <div style={{ height: 10 }} />
                <table width="100%" cellSpacing="0" cellPadding="1">
                  <tbody>
                    <tr>
                      <td style={{ backgroundColor: "#053eff" }} />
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

export default CryptoProfileJobs;
