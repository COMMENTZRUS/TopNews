import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { apiFetch, extractApiError } from "../../lib/apiClient";

type Props = {
  pathPrefix: string;
  categoryKey: string;
  instanceTitle: string;
};

export default function CategoryJobSubmitForm({ pathPrefix, categoryKey, instanceTitle }: Props) {
  const { login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    const username = await resolveUsername();
    if (!username) {
      login();
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim();
    const url = String(fd.get("url") || "").trim();
    const text = String(fd.get("text") || "").trim();
    if (!title) {
      alert("Title is required.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch("/jobs", {
        method: "POST",
        token,
        json: {
          title,
          url,
          text: text || undefined,
          category: categoryKey,
        },
      });
      if (!res.ok) {
        const details = await extractApiError(res, "");
        alert(details ? `Submit failed: ${details}` : "Submit failed. Please try again.");
        return;
      }
      navigate(`${pathPrefix}/jobs`);
    } catch {
      alert("Network error submitting job. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <table border={0}>
      <tbody>
        <tr>
          <td style={{ padding: "8px 12px", color: "#444", fontSize: "12px" }}>
            Post a job to: <strong>{instanceTitle}</strong> —{" "}
            <Link to={`${pathPrefix}/jobs`} style={{ fontSize: "12px" }}>
              back to jobs
            </Link>
          </td>
        </tr>
        <tr>
          <td>
            <form onSubmit={handleSubmit} noValidate data-ftdp-ignore="true">
              <table border={0}>
                <tbody>
                  <tr>
                    <td>
                      <label htmlFor="job-title">title</label>
                    </td>
                    <td>
                      <input id="job-title" type="text" name="title" style={{ minWidth: "314px" }} />
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <label htmlFor="job-url">url</label>
                    </td>
                    <td>
                      <input id="job-url" type="text" name="url" size={50} style={{ width: "90%", maxWidth: "414px" }} />
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <label htmlFor="job-body">text</label>
                    </td>
                    <td>
                      <textarea id="job-body" name="text" rows={4} cols={49} />
                    </td>
                  </tr>
                  <tr>
                    <td />
                    <td>
                      <button type="submit" disabled={submitting}>
                        {submitting ? "submitting..." : "submit job"}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </form>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
