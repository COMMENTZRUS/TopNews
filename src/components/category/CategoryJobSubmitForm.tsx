import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrivy, useViewerSession } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";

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
      const res = await fetch(`${getApiBase()}/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          url,
          text: text || undefined,
          category: categoryKey,
        }),
      });
      if (!res.ok) {
        let details = "";
        try {
          const err = await res.json();
          details = String(err?.message || "");
        } catch {
          details = "";
        }
        alert(details ? `Submit failed: ${details}` : "Submit failed. Please try again.");
        return;
      }
      navigate(`${pathPrefix}/jobs`);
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
            <form onSubmit={handleSubmit} noValidate>
              <table border={0}>
                <tbody>
                  <tr>
                    <td>title</td>
                    <td>
                      <input type="text" name="title" style={{ minWidth: "314px" }} />
                    </td>
                  </tr>
                  <tr>
                    <td>url</td>
                    <td>
                      <input type="text" name="url" size={50} style={{ width: "90%", maxWidth: "414px" }} />
                    </td>
                  </tr>
                  <tr>
                    <td>text</td>
                    <td>
                      <textarea name="text" rows={4} cols={49} />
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
