import React, { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { getApiBase } from "../../lib/apiBase";

interface User {
  id?: string;
  _id?: string;
  username: string;
  about?: string;
  createdAt: string;
}

const IndexSelectedUser: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const { id } = useParams<{ id: string }>();

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `${getApiBase()}/users/findProtected/${encodeURIComponent(id)}`,
          { method: "GET", signal: controller.signal },
        );
        if (!response.ok) throw new Error(`Error: ${response.status}`);
        const data = (await response.json()) as User;
        if (!controller.signal.aborted) setUser(data);
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return;
        console.error("Fetch error:", error);
      }
    })();
    return () => controller.abort();
  }, [id]);

  if (!user) return <div>Loading...</div>;

  return (
    <div>
      <div>
        <p>User: {user.username}</p>
        <p>Created: {new Date(user.createdAt).toLocaleDateString()}</p>
      </div>
      <div>
        <p>About:</p>
        <p>{user.about}</p>
      </div>
    </div>
  );
};

export default IndexSelectedUser;
