import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { usePrivy } from "../assets/providers/authBridge";
import { HnPageShell } from "../components/layout/HnPageShell";
import { apiFetch, extractApiError, isAbortError } from "../lib/apiClient";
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
  myReputationUsdc?: number;
  myTipJarUsdc?: number;
  l1TipJarUsdc?: number;
  messages: ThreadMessage[];
}

export default function MessagesPage() {
  const { username: routePeer } = useParams<{ username?: string }>();
  const navigate = useNavigate();
  const { ready, authenticated, login, getAccessToken } = usePrivy();

  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [activeThread, setActiveThread] = useState<ThreadPayload | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [newRecipient, setNewRecipient] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [needsFunding, setNeedsFunding] = useState(false);
  const hasLoadedInboxRef = useRef(false);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);

  const loadInbox = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      if (!authenticated) {
        hasLoadedInboxRef.current = false;
        setLoadingInbox(false);
        return;
      }
      const isSilent = Boolean(options?.silent) || hasLoadedInboxRef.current;
      if (!isSilent) {
        setLoadingInbox(true);
        setInboxError(null);
      }
      try {
        const token = await getAccessToken();
        if (!token || signal?.aborted) return;
        const res = await apiFetch("/messages/inbox", { token, signal });
        if (!res.ok) {
          if (!signal?.aborted && !isSilent) {
            setInboxError(await extractApiError(res, `Could not load inbox (${res.status}).`));
          }
          return;
        }
        const data = (await res.json()) as { threads?: ThreadSummary[] };
        if (!signal?.aborted) {
          hasLoadedInboxRef.current = true;
          setInboxError(null);
          setThreads(Array.isArray(data?.threads) ? data.threads : []);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!signal?.aborted && !isSilent) {
          setInboxError("Network error loading inbox.");
        }
      } finally {
        if (!signal?.aborted) setLoadingInbox(false);
      }
    },
    [authenticated, getAccessToken],
  );

  const loadThread = useCallback(
    async (peerName: string, signal?: AbortSignal) => {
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
        if (!token || signal?.aborted) return;
        const res = await apiFetch(`/messages/thread/${encodeURIComponent(peerName.trim())}`, {
          token,
          signal,
        });
        if (signal?.aborted) return;
        if (!res.ok) {
          setThreadError(await extractApiError(res, "Could not load conversation."));
          setActiveThread(null);
          return;
        }
        const data = (await res.json()) as ThreadPayload;
        if (!signal?.aborted) {
          setActiveThread(data);
          void loadInbox(undefined, { silent: true });
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!signal?.aborted) {
          setThreadError("Network error loading conversation.");
          setActiveThread(null);
        }
      } finally {
        if (!signal?.aborted) setLoadingThread(false);
      }
    },
    [authenticated, getAccessToken, loadInbox],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadInbox(controller.signal);
    return () => controller.abort();
  }, [loadInbox]);

  useEffect(() => {
    if (!routePeer) {
      setActiveThread(null);
      setThreadError(null);
      setLoadingThread(false);
      return;
    }
    const controller = new AbortController();
    void loadThread(routePeer, controller.signal);
    return () => controller.abort();
  }, [routePeer, loadThread]);

  const activePeerUsername = activeThread?.peer.username ?? "";
  const activeMessageCount = activeThread?.messages.length ?? 0;

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el || !activePeerUsername) return;
    el.scrollTop = el.scrollHeight;
  }, [activePeerUsername, activeMessageCount]);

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
      const res = await apiFetch("/messages/send", {
        method: "POST",
        token,
        json: {
          recipientUsername: activeThread.peer.username,
          body: draft.trim(),
          maxFeeUsdc: activeThread.peer.threadAlreadyUnlocked
            ? 0
            : activeThread.peer.dmMode === "paid"
              ? activeThread.peer.dmPriceUsdc
              : 0,
        },
      });
      if (!res.ok) {
        const text = await extractApiError(res, `Failed to send message (${res.status})`);
        setSendError(text);
        if (/tip jar|reputation wallet/i.test(text)) setNeedsFunding(true);
        return;
      }
      const payload = (await res.json().catch(() => null)) as ThreadMessage | null;
      if (payload?.id) {
        setActiveThread((prev) =>
          prev
            ? {
                ...prev,
                peer: { ...prev.peer, threadAlreadyUnlocked: true },
                myTipJarUsdc:
                  typeof prev.myTipJarUsdc === "number" && payload.paidAmountUsdc > 0
                    ? Math.max(0, Number((prev.myTipJarUsdc - payload.paidAmountUsdc).toFixed(2)))
                    : prev.myTipJarUsdc,
                messages: [...prev.messages, payload],
              }
            : prev,
        );
      }
      setDraft("");
      void loadInbox(undefined, { silent: true });
    } catch {
      setSendError("Network error sending message. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <HnPageShell
      accentColor="#053eff"
      navLeft={
        <>
          <b className="hnname" style={{ color: "white", marginLeft: "4px" }}>
            <Link style={{ color: "white" }} to="/profile">
              ← Profile
            </Link>
          </b>
          {" | "}
          <Link style={{ color: "white" }} to="/messages">
            Inbox
          </Link>
          {" | "}
          <Link style={{ color: "white" }} to="/profile/messages">
            DM Settings
          </Link>
        </>
      }
      contentStyle={{ padding: "14px", fontFamily: "Verdana, Geneva, sans-serif", fontSize: "12px" }}
    >
      {!ready ? (
        <div style={{ padding: "16px 0", color: "#828282" }}>Loading messages...</div>
      ) : !authenticated ? (
        <div style={{ padding: "16px 0" }}>
          <p>Sign in to view and send direct messages.</p>
          <button type="button" onClick={login} style={{ cursor: "pointer" }}>
            Sign In
          </button>
        </div>
      ) : (
        <div
          className="tn-messages-layout"
          data-clarity-mask="true"
          style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}
        >
          {/* Left: Conversations + New DM */}
          <div
            className="tn-messages-sidebar"
            style={{
              flex: "1 1 240px",
              maxWidth: "300px",
              minWidth: 0,
              boxSizing: "border-box",
              backgroundColor: "#fff",
              border: "1px solid #d9d9d9",
              borderRadius: "6px",
              padding: "10px",
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: "8px" }}>Inbox</div>
            <form
              onSubmit={handleOpenNew}
              data-ftdp-ignore="true"
              style={{ display: "flex", gap: "4px", marginBottom: "10px" }}
            >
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
            {inboxError ? (
              <div style={{ color: "#c00", fontSize: "11px", marginBottom: "6px" }}>{inboxError}</div>
            ) : null}
            {loadingInbox && threads.length === 0 ? (
              <div style={{ color: "#828282", fontSize: "11px" }}>Loading...</div>
            ) : threads.length === 0 ? (
              <div style={{ color: "#828282", fontSize: "11px" }}>No conversations yet.</div>
            ) : (
              threads.map((t) => {
                const isActive = routePeer?.toLowerCase() === t.peerUsername.toLowerCase();
                return (
                  <button
                    type="button"
                    key={t.peerUsername}
                    aria-current={isActive ? "true" : undefined}
                    onClick={() => navigate(`/messages/${encodeURIComponent(t.peerUsername)}`)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px",
                      border: "none",
                      borderBottom: "1px solid #f0f0f0",
                      cursor: "pointer",
                      backgroundColor: isActive ? "#eef3ff" : "transparent",
                      borderRadius: "4px",
                      fontFamily: "inherit",
                      fontSize: "inherit",
                      color: "inherit",
                      boxSizing: "border-box",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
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
                            flexShrink: 0,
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
                  </button>
                );
              })
            )}
          </div>

          {/* Right: Active Thread */}
          <div
            className="tn-messages-thread"
            style={{
              flex: "2 1 320px",
              minWidth: 0,
              boxSizing: "border-box",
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
                  Configure your own free, reputation-gated, or paid USDC inbox rules in your{" "}
                  <Link to="/profile/messages" style={{ color: "#053eff", textDecoration: "underline" }}>
                    DM settings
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
                        ? `Paid DM: $${activeThread.peer.dmPriceUsdc.toFixed(2)} USDC from TopNews Tip Jar`
                        : activeThread.peer.dmMode === "reputation" &&
                            activeThread.peer.dmMinReputationUsdc > 0
                          ? `Requires $${activeThread.peer.dmMinReputationUsdc.toFixed(2)} USDC Reputation`
                          : "Open inbox (free)"}
                  </div>
                </div>

                {!activeThread.peer.threadAlreadyUnlocked &&
                activeThread.peer.dmMode === "paid" &&
                activeThread.peer.dmPriceUsdc > 0 &&
                typeof activeThread.myTipJarUsdc === "number" ? (
                  <div
                    style={{
                      marginBottom: "10px",
                      padding: "6px 8px",
                      borderRadius: "4px",
                      fontSize: "11px",
                      backgroundColor:
                        activeThread.myTipJarUsdc < activeThread.peer.dmPriceUsdc
                          ? "#fff7e6"
                          : "#f3faf6",
                      border:
                        activeThread.myTipJarUsdc < activeThread.peer.dmPriceUsdc
                          ? "1px solid #f0d399"
                          : "1px solid #cce8d8",
                      color:
                        activeThread.myTipJarUsdc < activeThread.peer.dmPriceUsdc
                          ? "#8a4b00"
                          : "#0d7a4f",
                    }}
                  >
                    Spendable TopNews Tip Jar balance:{" "}
                    <strong>${activeThread.myTipJarUsdc.toFixed(2)} USDC</strong>
                    {typeof activeThread.l1TipJarUsdc === "number" && activeThread.l1TipJarUsdc > 0
                      ? ` (Unified L1 Tip Jar: $${activeThread.l1TipJarUsdc.toFixed(2)} USDC — paid DMs debit your TopNews Tip Jar separately)`
                      : null}
                    {activeThread.myTipJarUsdc < activeThread.peer.dmPriceUsdc ? (
                      <>
                        {" · "}
                        <Link
                          to="/profile?fund=topnews_tip_jar#usdc-wallets"
                          style={{ color: "#053eff", textDecoration: "underline", fontWeight: 700 }}
                        >
                          Fund Tip Jar
                        </Link>
                      </>
                    ) : null}
                  </div>
                ) : null}

                <div
                  ref={messagesScrollRef}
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

                <form onSubmit={(e) => void handleSend(e)} data-ftdp-ignore="true">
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
                          <Link
                            to={
                              /tip jar/i.test(sendError)
                                ? "/profile?fund=topnews_tip_jar#usdc-wallets"
                                : "/profile#usdc-wallets"
                            }
                            style={{ color: "#053eff", textDecoration: "underline" }}
                          >
                            {/tip jar/i.test(sendError) ? "Fund Tip Jar" : "Go to Profile Wallets"}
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
    </HnPageShell>
  );
}
