import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import HeaderMain from "./header";
import { usePrivy } from "../assets/providers/authBridge";
import { getApiBase } from "../lib/apiBase";
import { Og69Badge } from "../components/Og69Badge";
import { timeSince } from "../lib/safeUrl";

interface ThreadSummary {
  peerUsername: string;
  peerOg69Verified: boolean;
  peerReputationUsdc: number;
  lastMessage: string;
  lastMessageAt: string;
  lastFromMe: boolean;
  unreadCount: number;
}

interface ThreadMessage {
  id: string;
  fromMe: boolean;
  senderUsername: string;
  body: string;
  paidAmountUsdc: number;
  createdAt: string;
}

interface ThreadPayload {
  peer: {
    username: string;
    og69Verified: boolean;
    reputationUsdc: number;
    dmMode: string;
    dmMinReputationUsdc: number;
    dmPriceUsdc: number;
    threadAlreadyUnlocked: boolean;
  };
  myReputationUsdc: number;
  myTipJarUsdc: number;
  messages: ThreadMessage[];
}

export default function MessagesPage() {
  const { username: routePeer } = useParams<{ username?: string }>();
  const navigate = useNavigate();
  const { authenticated, login, getAccessToken } = usePrivy();

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [activeThread, setActiveThread] = useState<ThreadPayload | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [newRecipient, setNewRecipient] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [needsFunding, setNeedsFunding] = useState(false);

  const loadInbox = useCallback(async () => {
    if (!authenticated) {
      setLoadingInbox(false);
      return;
    }
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(`${getApiBase()}/messages/inbox`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { threads?: ThreadSummary[] };
        setThreads(Array.isArray(data?.threads) ? data.threads : []);
      }
    } finally {
      setLoadingInbox(false);
    }
  }, [authenticated, getAccessToken]);

  const loadThread = useCallback(
    async (peerName: string) => {
      if (!authenticated || !peerName.trim()) {
        setActiveThread(null);
        return;
      }
      setLoadingThread(true);
      setThreadError(null);
      setSendError(null);
      setNeedsFunding(false);
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch(
          `${getApiBase()}/messages/thread/${encodeURIComponent(peerName.trim())}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { message?: string } | null;
          setThreadError(err?.message || "Could not load conversation.");
          setActiveThread(null);
          return;
        }
        const data = (await res.json()) as ThreadPayload;
        setActiveThread(data);
        void loadInbox();
      } finally {
        setLoadingThread(false);
      }
    },
    [authenticated, getAccessToken, loadInbox],
  );

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (routePeer) {
      void loadThread(routePeer);
    } else {
      setActiveThread(null);
    }
  }, [routePeer, loadThread]);

  const handleOpenNew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newRecipient.trim();
    if (!clean) return;
    setNewRecipient("");
    navigate(`/messages/${encodeURIComponent(clean)}`);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !draft.trim() || sending) return;
    setSending(true);
    setSendError(null);
    setNeedsFunding(false);
    try {
      const token = await getAccessToken();
      if (!token) {
        login();
        return;
      }
      const res = await fetch(`${getApiBase()}/messages/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipientUsername: activeThread.peer.username,
          body: draft.trim(),
        }),
      });
      const payload = (await res.json().catch(() => null)) as
        | (ThreadMessage & { message?: string | string[] })
        | null;
      if (!res.ok) {
        const msg = Array.isArray(payload?.message) ? payload.message[0] : payload?.message;
        const text = msg || `Failed to send message (${res.status})`;
        setSendError(text);
        if (/tip jar|reputation wallet/i.test(text)) setNeedsFunding(true);
        return;
      }
      if (payload?.id) {
        setActiveThread((prev) =>
          prev
            ? {
                ...prev,
                peer: { ...prev.peer, threadAlreadyUnlocked: true },
                messages: [...prev.messages, payload],
              }
            : prev,
        );
      }
      setDraft("");
      void loadInbox();
    } finally {
      setSending(false);
    }
  };

  return (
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
                        <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
                          <Link style={{ color: "white" }} to="/messages">
                            Direct Messages
                          </Link>
                        </b>{" "}
                        <Link style={{ color: "white" }} to="/notifications">
                          alerts
                        </Link>
                        {" | "}
                        <Link style={{ color: "white" }} to="/top">
                          top
                        </Link>
                        {" | "}
                        <Link style={{ color: "white" }} to="/leaders">
                          leaders
                        </Link>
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
          <tr>
            <td style={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}>
              {!authenticated ? (
                <div style={{ padding: "16px 0" }}>
                  <p>Sign in to view and send direct messages.</p>
                  <button type="button" onClick={login} style={{ cursor: "pointer" }}>
                    Sign In
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                  {/* Left: Conversations + New DM */}
                  <div
                    style={{
                      flex: "1 1 230px",
                      maxWidth: "300px",
                      backgroundColor: "#fff",
                      border: "1px solid #d9d9d9",
                      borderRadius: "6px",
                      padding: "10px",
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: "8px" }}>Inbox</div>
                    <form onSubmit={handleOpenNew} style={{ display: "flex", gap: "4px", marginBottom: "10px" }}>
                      <input
                        type="text"
                        value={newRecipient}
                        onChange={(e) => setNewRecipient(e.target.value)}
                        placeholder="Start DM with username..."
                        style={{ flex: 1, fontSize: "11px", padding: "4px 6px", minWidth: 0 }}
                      />
                      <button type="submit" style={{ fontSize: "11px", padding: "4px 8px", cursor: "pointer" }}>
                        Go
                      </button>
                    </form>
                    {loadingInbox ? (
                      <div style={{ color: "#828282", fontSize: "11px" }}>Loading...</div>
                    ) : threads.length === 0 ? (
                      <div style={{ color: "#828282", fontSize: "11px" }}>No conversations yet.</div>
                    ) : (
                      threads.map((t) => {
                        const isActive = routePeer?.toLowerCase() === t.peerUsername.toLowerCase();
                        return (
                          <div
                            key={t.peerUsername}
                            onClick={() => navigate(`/messages/${encodeURIComponent(t.peerUsername)}`)}
                            style={{
                              padding: "8px",
                              borderBottom: "1px solid #f0f0f0",
                              cursor: "pointer",
                              backgroundColor: isActive ? "#eef3ff" : "transparent",
                              borderRadius: "4px",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span>
                                <strong>{t.peerUsername}</strong>
                                <Og69Badge verified={t.peerOg69Verified} />
                              </span>
                              {t.unreadCount > 0 && (
                                <span
                                  style={{
                                    backgroundColor: "#ff6600",
                                    color: "#fff",
                                    borderRadius: "10px",
                                    padding: "1px 6px",
                                    fontSize: "10px",
                                    fontWeight: 700,
                                  }}
                                >
                                  {t.unreadCount}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: "11px",
                                color: "#666",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                marginTop: "2px",
                              }}
                            >
                              {t.lastFromMe ? "You: " : ""}
                              {t.lastMessage}
                            </div>
                            <div style={{ fontSize: "10px", color: "#999", marginTop: "2px" }}>
                              {timeSince(t.lastMessageAt)}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Right: Active Thread */}
                  <div
                    style={{
                      flex: "2 1 360px",
                      backgroundColor: "#fff",
                      border: "1px solid #d9d9d9",
                      borderRadius: "6px",
                      padding: "12px",
                      minHeight: "260px",
                    }}
                  >
                    {!routePeer ? (
                      <div style={{ color: "#828282", padding: "24px 8px" }}>
                        Select a conversation on the left or enter a username to start a direct message.
                        <div style={{ marginTop: "8px", fontSize: "11px" }}>
                          Configure your own free, reputation-gated, or paid USDC inbox rules on your{" "}
                          <Link to="/profile" style={{ color: "#053eff", textDecoration: "underline" }}>
                            profile page
                          </Link>
                          .
                        </div>
                      </div>
                    ) : loadingThread ? (
                      <div style={{ color: "#828282" }}>Loading conversation...</div>
                    ) : threadError ? (
                      <div style={{ color: "#c00" }}>{threadError}</div>
                    ) : activeThread ? (
                      <>
                        <div
                          style={{
                            borderBottom: "1px solid #eee",
                            paddingBottom: "8px",
                            marginBottom: "10px",
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: "6px",
                          }}
                        >
                          <div>
                            <Link
                              to={`/user/${encodeURIComponent(activeThread.peer.username)}`}
                              style={{ fontWeight: 700, color: "#000", textDecoration: "underline" }}
                            >
                              {activeThread.peer.username}
                            </Link>
                            <Og69Badge verified={activeThread.peer.og69Verified} />
                            <span style={{ fontSize: "11px", color: "#828282", marginLeft: "8px" }}>
                              rep: ${activeThread.peer.reputationUsdc.toFixed(2)} USDC
                            </span>
                          </div>
                          <div style={{ fontSize: "11px", color: "#666" }}>
                            {activeThread.peer.threadAlreadyUnlocked
                              ? "Thread unlocked (free replies)"
                              : activeThread.peer.dmMode === "paid" && activeThread.peer.dmPriceUsdc > 0
                                ? `Paid DM: $${activeThread.peer.dmPriceUsdc.toFixed(2)} USDC from Tip Jar`
                                : activeThread.peer.dmMode === "reputation" &&
                                    activeThread.peer.dmMinReputationUsdc > 0
                                  ? `Requires $${activeThread.peer.dmMinReputationUsdc.toFixed(2)} USDC Reputation`
                                  : "Open inbox (free)"}
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                            maxHeight: "380px",
                            overflowY: "auto",
                            marginBottom: "12px",
                          }}
                        >
                          {activeThread.messages.length === 0 ? (
                            <div style={{ color: "#828282", fontSize: "11px", padding: "12px 0" }}>
                              No messages yet. Say hello!
                            </div>
                          ) : (
                            activeThread.messages.map((m) => (
                              <div
                                key={m.id}
                                style={{
                                  alignSelf: m.fromMe ? "flex-end" : "flex-start",
                                  backgroundColor: m.fromMe ? "#eaf1ff" : "#f4f4f4",
                                  borderRadius: "8px",
                                  padding: "8px 10px",
                                  maxWidth: "82%",
                                }}
                              >
                                <div style={{ fontSize: "10px", color: "#777", marginBottom: "3px" }}>
                                  <strong>{m.senderUsername}</strong> · {timeSince(m.createdAt)}
                                  {m.paidAmountUsdc > 0 ? ` · paid $${m.paidAmountUsdc.toFixed(2)} USDC` : ""}
                                </div>
                                <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{m.body}</div>
                              </div>
                            ))
                          )}
                        </div>

                        <form onSubmit={(e) => void handleSend(e)}>
                          <textarea
                            rows={3}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            placeholder={`Message ${activeThread.peer.username}...`}
                            style={{ width: "100%", boxSizing: "border-box", padding: "6px", fontSize: "12px" }}
                          />
                          <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "10px" }}>
                            <button
                              type="submit"
                              disabled={sending || !draft.trim()}
                              style={{ padding: "5px 14px", fontSize: "12px", cursor: "pointer" }}
                            >
                              {sending
                                ? "Sending..."
                                : !activeThread.peer.threadAlreadyUnlocked &&
                                    activeThread.peer.dmMode === "paid" &&
                                    activeThread.peer.dmPriceUsdc > 0
                                  ? `Send ($${activeThread.peer.dmPriceUsdc.toFixed(2)} USDC)`
                                  : "Send Message"}
                            </button>
                            {sendError && (
                              <span style={{ color: "#c00", fontSize: "11px" }}>
                                {sendError}{" "}
                                {needsFunding ? (
                                  <Link to="/profile" style={{ color: "#053eff", textDecoration: "underline" }}>
                                    Go to Profile Wallets
                                  </Link>
                                ) : null}
                              </span>
                            )}
                          </div>
                        </form>
                      </>
                    ) : null}
                  </div>
                </div>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </center>
  );
}
