import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePrivy } from "../../assets/providers/authBridge";
import { getApiBase } from "../../lib/apiBase";
import { pathPrefixForCategoryKey } from "../../lib/categoryInstances";
import { UsdcWalletsPanel } from "./UsdcWalletsPanel";

interface User {
  id?: string;
  _id?: string;
  username: string;
  email?: string;
  about?: string;
  createdAt: string;
  submissions: string[];
  comments: string[];
  upvotedSubmissions: string[];
  jobs: string[];
}

const IndexCurrentUser: React.FC = () => {
  const navigate = useNavigate();
  const { authenticated, login, getAccessToken } = usePrivy();
  const [user, setUser] = useState<User | null>(null);
  const [changeEmail, setChangeEmail] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [aboutInput, setAboutInput] = useState("");
  const [jobDetails, setJobDetails] = useState({
    title: "",
    url: "",
    body: "",
    category: "",
  });

  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const response = await fetch(`${getApiBase()}/users/me`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Error: ${response.status}`);
        const data = (await response.json()) as User;
        if (!controller.signal.aborted) setUser(data);
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        console.error("Fetch error:", error);
      }
    })();
    return () => controller.abort();
  }, [authenticated, getAccessToken]);

  const toggleEmailChange = () => {
    setEmailError(null);
    setChangeEmail((prev) => !prev);
  };

  const updateUserField = async (field: string, value: string) => {
    const userId = user?.id ?? user?._id;
    if (!userId) return;
    if (field === "email") {
      const clean = value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        setEmailError("Please enter a valid email address.");
        return;
      }
      setEmailError(null);
      value = clean;
    }
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await fetch(`${getApiBase()}/users/${encodeURIComponent(userId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ [field]: value }),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
        const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
        if (field === "email") {
          setEmailError(msg || `Unable to update email (${response.status})`);
        }
        return;
      }
      const updatedUser = (await response.json()) as User;
      setUser((prev) => (prev ? { ...prev, ...updatedUser } : updatedUser));
      if (field === "email") toggleEmailChange();
    } catch (error) {
      console.error("Update error:", error);
      if (field === "email") setEmailError("Network error updating email.");
    }
  };

  const createJob = async () => {
    if (!jobDetails.category) return;
    const token = await getAccessToken();
    if (!token) {
      login();
      return;
    }
    try {
      const response = await fetch(`${getApiBase()}/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: jobDetails.title,
          url: jobDetails.url,
          text: jobDetails.body || undefined,
          category: jobDetails.category,
        }),
      });
      if (!response.ok) throw new Error("Error posting job");
      navigate(`${pathPrefixForCategoryKey(jobDetails.category)}/jobs`);
    } catch (error) {
      console.error("Job posting error:", error);
    }
  };

  if (!user) return <div>Loading...</div>;

  return (
    <div>
      <div>
        <p>User: {user.username}</p>
        <p>Created: {new Date(user.createdAt).toLocaleDateString()}</p>
      </div>
      <UsdcWalletsPanel />
      <div>
        <p>About:</p>
        <p>{user.about ? user.about : ""}</p>
        <textarea
          value={aboutInput}
          onChange={(e) => setAboutInput(e.target.value)}
          rows={5}
          cols={60}
        />
        <br />
        <br />
        <button onClick={() => void updateUserField("about", aboutInput)}>
          {user.about ? "Update About" : "Add About"}
        </button>
      </div>
      <br />
      <div>
        <p>Email:</p>
        {changeEmail ? (
          <div>
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={user.email || "Enter your email"}
            />
            <button onClick={() => void updateUserField("email", emailInput)}>
              Save Email
            </button>
            {emailError && (
              <div style={{ color: "#c00", fontSize: "11px", marginTop: "4px" }}>
                {emailError}
              </div>
            )}
          </div>
        ) : (
          <p>{user.email || "No email provided"}</p>
        )}
        <button onClick={toggleEmailChange}>
          {changeEmail ? "Cancel" : "Change Email"}
        </button>
      </div>
      <br />
      <div style={{ marginBottom: "10px" }}>
        <p>Post a Job:</p>
        <div>
          <div>
            <label>Category:</label>
          </div>
          <br />
          <select
            value={jobDetails.category || ""}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, category: e.target.value }))
            }
          >
            <option value="">Select a job category</option>
            <option value="Crypto">Crypto</option>
            <option value="AI">AI</option>
            <option value="Memecoins">Memecoins</option>
            <option value="DePIN">Podcasts</option>
            <option value="NFT">NFT</option>
            <option value="DeSci">DeSci</option>
            <option value="Film">Film</option>
            <option value="Gaming">Gaming</option>
            <option value="awesome-news">Awesome News</option>
            <option value="a-rich-mans-news">A Rich Mans News</option>
            <option value="brutal-news">Brutal News</option>
          </select>
        </div>
        <br />
        <div>
          <div>
            <label>Title:</label>
          </div>
          <br />
          <input
            type="text"
            value={jobDetails.title}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, title: e.target.value }))
            }
          />
        </div>
        <div>
          <div style={{ marginTop: "10px" }}>
            <label>URL:</label>
          </div>
          <br />
          <input
            type="text"
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            value={jobDetails.url}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, url: e.target.value }))
            }
          />
        </div>
        <div>
          <div style={{ marginTop: "10px" }}>
            <label>Body:</label>
          </div>
          <br />
          <textarea
            value={jobDetails.body}
            style={{ width: "-webkit-fill-available", marginBottom: "6px" }}
            onChange={(e) =>
              setJobDetails((prev) => ({ ...prev, body: e.target.value }))
            }
          />
        </div>
        <br />
        <button onClick={() => void createJob()}>Submit Job Post</button>
      </div>
    </div>
  );
};

export default IndexCurrentUser;
