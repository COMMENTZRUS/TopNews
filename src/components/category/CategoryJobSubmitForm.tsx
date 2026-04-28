import type { FormEvent } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { Link } from "react-router-dom";
import { getApiBase } from "../../lib/apiBase";

type Props = {
  pathPrefix: string;
  categoryKey: string;
  instanceTitle: string;
};

export default function CategoryJobSubmitForm({ pathPrefix, categoryKey, instanceTitle }: Props) {
  const { login, authenticated, user } = usePrivy();

  const resolveUsername = async (): Promise<string | null> => {
    if (authenticated && user?.id) {
      try {
        const res = await fetch(
          `${getApiBase()}/users/find/privy/${encodeURIComponent(String(user.id))}`,
        );
        if (res.ok) {
          const userDoc = await res.json();
          const name = String(userDoc?.username || "").trim();
          if (name) {
            localStorage.setItem("username", name);
            return name;
          }
        }
      } catch {
        // fall through
      }
    }
    const cached = localStorage.getItem("username");
    if (cached && cached !== "null") return cached;
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const username = await resolveUsername();
    if (!username) {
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
    const res = await fetch(`${getApiBase()}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        url,
        text: text || undefined,
        author: username,
        category: categoryKey,
        isFlagged: 0,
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
    window.location.href = `${pathPrefix}/jobs`;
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
                      <button type="submit">submit job</button>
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
