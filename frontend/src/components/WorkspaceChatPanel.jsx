import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, extractApiError } from "../api/client.js";

const REACTION_EMOJIS = ["👍", "❤️", "😂", "🔥", "✅", "👀"];
const VALID_EMOJI_SET = new Set(REACTION_EMOJIS);

function getInitials(name = "") {
  const clean = String(name).trim();
  return clean ? clean.slice(0, 2).toUpperCase() : "U";
}

function readJsonStorage(key, fallback = {}) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : fallback;
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

function sanitizeReactionsMap(rawMap) {
  if (!rawMap || typeof rawMap !== "object") return {};
  const clean = {};
  for (const [msgId, byUser] of Object.entries(rawMap)) {
    if (!byUser || typeof byUser !== "object") continue;
    const valid = {};
    for (const [user, emoji] of Object.entries(byUser)) {
      if (typeof emoji === "string" && VALID_EMOJI_SET.has(emoji)) {
        valid[user] = emoji;
      }
    }
    if (Object.keys(valid).length > 0) clean[msgId] = valid;
  }
  return clean;
}

function hydrateReactionsFromMessages(list = []) {
  const next = {};
  for (const m of list) {
    if (m?.reactions && typeof m.reactions === "object") {
      const valid = {};
      for (const [user, emoji] of Object.entries(m.reactions)) {
        if (typeof emoji === "string" && VALID_EMOJI_SET.has(emoji)) {
          valid[user] = emoji;
        }
      }
      if (Object.keys(valid).length > 0) {
        next[String(m.id)] = valid;
      }
    }
  }
  return next;
}

function renderFormattedBody(
  body,
  { currentUsername, onOpenIncidentById, onMentionClick }
) {
  const tokens = String(body || "").split(/((?:#\d+)|(?:@[A-Za-z0-9_.-]+))/g);
  return tokens.map((part, idx) => {
    const incidentMatch = part.match(/^#(\d+)$/);
    if (incidentMatch) {
      const id = Number(incidentMatch[1]);
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenIncidentById?.(id);
          }}
          style={{
            display: "inline-flex",
            width: "auto",
            margin: "0 2px",
            padding: "1px 6px",
            borderRadius: 6,
            border: "1px solid var(--nat-mint)",
            background: "var(--nat-leaf)",
            color: "var(--nat-deep)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          #{id}
        </button>
      );
    }

    const mentionMatch = part.match(/^@([A-Za-z0-9_.-]+)$/);
    if (mentionMatch) {
      const handle = mentionMatch[1];
      const isSelf = handle === currentUsername;
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMentionClick?.(handle);
          }}
          style={{
            display: "inline-flex",
            width: "auto",
            margin: "0 2px",
            padding: "1px 6px",
            borderRadius: 6,
            border: isSelf ? "1px solid #f59e0b" : "1px solid var(--nat-mint)",
            background: isSelf ? "#fef3c7" : "var(--bg-hover)",
            color: isSelf ? "#92400e" : "var(--nat-deep)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          @{handle}
        </button>
      );
    }

    return <span key={idx}>{part}</span>;
  });
}

export default function WorkspaceChatPanel({
  workspaceSlug,
  workspaceName,
  csrfToken,
  currentUsername,
  syncTick,
  onMessageSent,
  onOpenIncidentById,
  onNotify,
}) {
  const presenceKey = `opsflow_presence_${workspaceSlug || "default"}`;
  const reactionsKey = `opsflow_chat_reactions_${workspaceSlug || "default"}`;
  const repliesKey = `opsflow_chat_replies_${workspaceSlug || "default"}`;

  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [presenceMap, setPresenceMap] = useState(() =>
    readJsonStorage(presenceKey, {})
  );
  const [reactionsMap, setReactionsMap] = useState(() =>
    sanitizeReactionsMap(readJsonStorage(reactionsKey, {}))
  );
  const [repliesMap, setRepliesMap] = useState(() =>
    readJsonStorage(repliesKey, {})
  );

  const [activeMenuMsgId, setActiveMenuMsgId] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const seenIdsRef = useRef(new Set());
  const initializedRef = useRef(false);
  const threadRef = useRef(null);
  const inputRef = useRef(null);
  const presenceChannelRef = useRef(null);
  const chatMetaChannelRef = useRef(null);

  async function loadMessages({ silent = false } = {}) {
    if (!workspaceSlug) return;
    if (!silent) setLoading(true);
    try {
      const { ok, data } = await apiFetch(
        `/workspaces/${encodeURIComponent(workspaceSlug)}/messages/`
      );
      if (ok && Array.isArray(data)) {
        if (initializedRef.current) {
          for (const m of data) {
            if (!seenIdsRef.current.has(m.id)) {
              const author = m.author?.username || "User";
              if (author !== currentUsername) {
                const mentionedMe = String(m.body || "").includes(
                  `@${currentUsername}`
                );
                const kind = mentionedMe ? "MENTION" : "MESSAGE";
                onNotify?.({
                  id: `msg-${m.id}-${Date.now()}`,
                  kind,
                  type: mentionedMe ? "mention" : "message",
                  title: mentionedMe
                    ? `${author} mentioned you`
                    : `New message from ${author}`,
                  detail: m.body,
                  createdAt: m.created_at || new Date().toISOString(),
                });
              }
            }
          }
        }
        seenIdsRef.current = new Set(data.map((m) => m.id));
        initializedRef.current = true;
        setMessages(data);

        const hydrated = hydrateReactionsFromMessages(data);
        if (Object.keys(hydrated).length > 0) {
          setReactionsMap((prev) => {
            const merged = { ...prev, ...hydrated };
            writeJsonStorage(reactionsKey, merged);
            return merged;
          });
        }
        setError("");
      } else if (!silent) {
        setError(extractApiError(data, "Failed to load workspace chat."));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function loadMembers() {
    if (!workspaceSlug) return;
    try {
      const { ok, data } = await apiFetch(
        `/workspaces/${encodeURIComponent(workspaceSlug)}/members/`
      );
      if (ok && Array.isArray(data)) setMembers(data);
    } catch {
      // fallback via messages
    }
  }

  useEffect(() => {
    initializedRef.current = false;
    seenIdsRef.current = new Set();
    setPresenceMap(readJsonStorage(presenceKey, {}));
    setReactionsMap(sanitizeReactionsMap(readJsonStorage(reactionsKey, {})));
    setRepliesMap(readJsonStorage(repliesKey, {}));
    setActiveMenuMsgId(null);
    setReplyingTo(null);
    loadMessages();
    loadMembers();
  }, [workspaceSlug, presenceKey, reactionsKey, repliesKey]);

  useEffect(() => {
    if (syncTick) {
      loadMessages({ silent: true });
      setPresenceMap(readJsonStorage(presenceKey, {}));
      setRepliesMap(readJsonStorage(repliesKey, {}));
    }
  }, [syncTick, workspaceSlug, presenceKey, repliesKey]);

  useEffect(() => {
    if (!workspaceSlug || !currentUsername) return;
    const presCh =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("opsflow_presence_sync")
        : null;
    const metaCh =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("opsflow_chat_meta_sync")
        : null;

    presenceChannelRef.current = presCh;
    chatMetaChannelRef.current = metaCh;

    const beat = () => {
      const ts = Date.now();
      const cur = readJsonStorage(presenceKey, {});
      cur[currentUsername] = ts;
      writeJsonStorage(presenceKey, cur);
      setPresenceMap(cur);
      presCh?.postMessage({ workspaceSlug, username: currentUsername, ts });
    };

    beat();
    const hb = setInterval(beat, 15000);
    const clk = setInterval(() => setNowMs(Date.now()), 5000);

    const onPresMsg = (ev) => {
      const p = ev?.data;
      if (p?.workspaceSlug !== workspaceSlug || !p?.username) return;
      const cur = readJsonStorage(presenceKey, {});
      cur[p.username] = p.ts || Date.now();
      writeJsonStorage(presenceKey, cur);
      setPresenceMap(cur);
    };

    const onMetaMsg = (ev) => {
      const p = ev?.data;
      if (p?.workspaceSlug !== workspaceSlug) return;
      if (p.reactionsMap) {
        const cleaned = sanitizeReactionsMap(p.reactionsMap);
        writeJsonStorage(reactionsKey, cleaned);
        setReactionsMap(cleaned);
      }
      if (p.repliesMap) {
        writeJsonStorage(repliesKey, p.repliesMap);
        setRepliesMap(p.repliesMap);
      }
    };

    presCh?.addEventListener("message", onPresMsg);
    metaCh?.addEventListener("message", onMetaMsg);

    return () => {
      clearInterval(hb);
      clearInterval(clk);
      presCh?.removeEventListener("message", onPresMsg);
      metaCh?.removeEventListener("message", onMetaMsg);
      presCh?.close();
      metaCh?.close();
    };
  }, [workspaceSlug, currentUsername, presenceKey, reactionsKey, repliesKey]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages.length]);

  const roster = useMemo(() => {
    const map = new Map();
    for (const m of members) {
      const uname = m.user?.username || m.username;
      if (uname) {
        map.set(uname, {
          username: uname,
          role: (m.role || "MEMBER").toUpperCase(),
        });
      }
    }
    for (const msg of messages) {
      const uname = msg.author?.username;
      if (uname && !map.has(uname)) {
        map.set(uname, { username: uname, role: "MEMBER" });
      }
    }
    if (currentUsername && !map.has(currentUsername)) {
      map.set(currentUsername, { username: currentUsername, role: "YOU" });
    }

    const q = memberSearch.trim().toLowerCase();
    return Array.from(map.values())
      .filter((x) => !q || x.username.toLowerCase().includes(q))
      .map((person) => {
        const lastSeen = presenceMap[person.username] || 0;
        const isOnline =
          person.username === currentUsername || nowMs - lastSeen <= 35000;
        return { ...person, isOnline };
      })
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
  }, [members, messages, presenceMap, nowMs, currentUsername, memberSearch]);

  function insertMention(uname) {
    setBody((prev) => {
      const t = prev.trimEnd();
      return t ? `${t} @${uname} ` : `@${uname} `;
    });
    inputRef.current?.focus();
  }

  function startReply(msg) {
    setReplyingTo({
      id: msg.id,
      author: msg.author?.username || "User",
      body: msg.body,
    });
    setActiveMenuMsgId(null);
    inputRef.current?.focus();
  }

  async function setSingleUserReaction(messageId, emoji) {
    if (!currentUsername || !workspaceSlug || !VALID_EMOJI_SET.has(emoji)) return;
    setActiveMenuMsgId(null);

    const { ok, data } = await apiFetch(
      `/workspaces/${encodeURIComponent(workspaceSlug)}/messages/${messageId}/reactions/`,
      { method: "POST", body: JSON.stringify({ emoji }) },
      csrfToken
    );

    const key = String(messageId);
    if (ok && data?.reactions) {
      const cleaned = sanitizeReactionsMap({ [key]: data.reactions });
      setReactionsMap((prev) => {
        const next = { ...prev };
        if (cleaned[key]) next[key] = cleaned[key];
        else delete next[key];
        writeJsonStorage(reactionsKey, next);
        chatMetaChannelRef.current?.postMessage({ workspaceSlug, reactionsMap: next });
        return next;
      });
      return;
    }

    // Fallback local toggle if endpoint unavailable
    setReactionsMap((prev) => {
      const next = { ...prev };
      const byUser = { ...(next[key] || {}) };
      if (byUser[currentUsername] === emoji) delete byUser[currentUsername];
      else byUser[currentUsername] = emoji;
      if (Object.keys(byUser).length === 0) delete next[key];
      else next[key] = byUser;
      writeJsonStorage(reactionsKey, next);
      chatMetaChannelRef.current?.postMessage({ workspaceSlug, reactionsMap: next });
      return next;
    });
  }

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || !workspaceSlug || sending) return;

    const previousBody = body;
    const activeReply = replyingTo;

    setSending(true);
    setError("");
    setBody("");
    setReplyingTo(null);

    try {
      const { ok, data } = await apiFetch(
        `/workspaces/${encodeURIComponent(workspaceSlug)}/messages/`,
        {
          method: "POST",
          body: JSON.stringify({
            body: trimmed,
            reply_to_id: activeReply?.id ?? null,
          }),
        },
        csrfToken
      );

      if (ok && data) {
        seenIdsRef.current.add(data.id);
        setMessages((prev) => [...prev, data]);

        if (activeReply) {
          const nextReplies = { ...repliesMap, [String(data.id)]: activeReply };
          setRepliesMap(nextReplies);
          writeJsonStorage(repliesKey, nextReplies);
          chatMetaChannelRef.current?.postMessage({
            workspaceSlug,
            repliesMap: nextReplies,
          });
        }

        if (data.reactions) {
          const cleaned = sanitizeReactionsMap({ [String(data.id)]: data.reactions });
          if (cleaned[String(data.id)]) {
            setReactionsMap((prev) => {
              const next = { ...prev, [String(data.id)]: cleaned[String(data.id)] };
              writeJsonStorage(reactionsKey, next);
              return next;
            });
          }
        }

        onMessageSent?.();
      } else {
        setBody(previousBody);
        setReplyingTo(activeReply);
        setError(extractApiError(data, "Failed to send message."));
      }
    } catch {
      setBody(previousBody);
      setReplyingTo(activeReply);
      setError("Network error while sending message.");
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "250px 1px minmax(0, 1fr)",
        gap: 0,
        marginTop: 12,
        alignItems: "stretch",
        background: "var(--bg-surface)",
        border: "1px solid var(--border)",
        borderRadius: 14,
        overflow: "hidden",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      {/* Left: All Inbox / Members */}
      <aside style={{ padding: 14, background: "var(--bg-surface)" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <strong
            style={{
              fontSize: 15,
              color: "var(--text-primary)",
              whiteSpace: "nowrap",
            }}
          >
            All Inbox
          </strong>
          <input
            type="text"
            placeholder="Search..."
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            style={inputLightStyle}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {roster.map((p) => (
            <button
              key={p.username}
              type="button"
              onClick={() => insertMention(p.username)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "9px 10px",
                borderRadius: 10,
                border: "1px solid var(--border)",
                background: "var(--bg-surface)",
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <div style={{ position: "relative", flexShrink: 0 }}>
                <div style={avatarStyle}>{getInitials(p.username)}</div>
                <span
                  style={{
                    position: "absolute",
                    right: -1,
                    bottom: -1,
                    width: 9,
                    height: 9,
                    borderRadius: "50%",
                    border: "2px solid var(--bg-surface)",
                    background: p.isOnline ? "var(--success)" : "var(--text-muted)",
                  }}
                />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--text-primary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {p.username}
                  {p.username === currentUsername ? " (You)" : ""}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {p.isOnline ? "Online" : "Offline"} · {p.role}
                </div>
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Divider */}
      <div
        aria-hidden="true"
        style={{
          width: 1,
          background: "var(--border)",
        }}
      />

      {/* Right: Workspace Thread */}
      <section
        style={{
          padding: 16,
          background: "var(--bg-surface)",
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: 12,
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={avatarStyle}>
              {getInitials(workspaceName || workspaceSlug)}
            </div>
            <div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: "var(--text-primary)",
                }}
              >
                {workspaceName || workspaceSlug}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {roster.filter((x) => x.isOnline).length} Online · Click msg to
                react/reply
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              loadMessages();
              loadMembers();
            }}
            style={btnOutlineStyle}
          >
            Refresh
          </button>
        </div>

        {error && (
          <p style={{ color: "#dc2626", fontSize: 12, margin: "8px 0 0" }}>
            {error}
          </p>
        )}

        <div
          ref={threadRef}
          onClick={() => setActiveMenuMsgId(null)}
          style={{
            height: 430,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 12,
            padding: "14px 4px",
          }}
        >
          {loading ? (
            <div
              style={{ margin: "auto", fontSize: 13, color: "var(--text-muted)" }}
            >
              Loading...
            </div>
          ) : messages.length === 0 ? (
            <div
              style={{ margin: "auto", fontSize: 13, color: "var(--text-muted)" }}
            >
              No messages yet.
            </div>
          ) : (
            messages.map((m, idx) => {
              const author = m.author?.username || "User";
              const isMine = author === currentUsername;
              const prevAuthor =
                idx > 0 ? messages[idx - 1]?.author?.username : null;
              const showHeader = prevAuthor !== author;
              const byUser = reactionsMap[String(m.id)] || {};
              const myEmoji = byUser[currentUsername] || null;
              const grouped = Object.entries(byUser).reduce((acc, [u, em]) => {
                if (!VALID_EMOJI_SET.has(em)) return acc;
                acc[em] = acc[em] || [];
                acc[em].push(u);
                return acc;
              }, {});
              const replyQuote =
                m.reply_to
                  ? {
                      author: m.reply_to.author?.username || "User",
                      body: m.reply_to.body,
                    }
                  : repliesMap[String(m.id)] || null;
              const isMenuOpen = activeMenuMsgId === m.id;

              return (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    flexDirection: isMine ? "row-reverse" : "row",
                    alignItems: "flex-start",
                    gap: 8,
                    alignSelf: isMine ? "flex-end" : "flex-start",
                    maxWidth: "78%",
                  }}
                >
                  <div
                    style={{
                      ...avatarStyle,
                      width: 28,
                      height: 28,
                      fontSize: 10,
                    }}
                  >
                    {isMine ? "ME" : getInitials(author)}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: isMine ? "flex-end" : "flex-start",
                    }}
                  >
                    {showHeader && (
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--text-muted)",
                          marginBottom: 4,
                        }}
                      >
                        <strong style={{ color: "var(--text-primary)" }}>
                          {isMine ? "Me" : author}
                        </strong>{" "}
                        {m.created_at &&
                          new Date(m.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                        {isMine ? "✓✓" : ""}
                      </div>
                    )}

                    {isMenuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "4px 8px",
                          marginBottom: 5,
                          borderRadius: 10,
                          background: "var(--bg-surface)",
                          border: "1px solid var(--border-strong)",
                          boxShadow: "var(--shadow-md)",
                        }}
                      >
                        {REACTION_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => setSingleUserReaction(m.id, emoji)}
                            style={{
                              width: "auto",
                              padding: "2px 5px",
                              borderRadius: 6,
                              border:
                                myEmoji === emoji
                                  ? "1px solid var(--accent)"
                                  : "none",
                              background:
                                myEmoji === emoji
                                  ? "var(--accent-soft)"
                                  : "transparent",
                              cursor: "pointer",
                            }}
                          >
                            {emoji}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => startReply(m)}
                          style={{
                            ...btnOutlineStyle,
                            marginLeft: 4,
                            padding: "2px 8px",
                            fontSize: 11,
                          }}
                        >
                          Reply
                        </button>
                      </div>
                    )}

                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMenuMsgId((cur) => (cur === m.id ? null : m.id));
                      }}
                      style={{
                        padding: "9px 13px",
                        borderRadius: 12,
                        background: isMine
                          ? "var(--nat-leaf)"
                          : "var(--bg-subtle)",
                        border: "1px solid var(--border)",
                        color: "var(--text-primary)",
                        fontSize: 13.5,
                        lineHeight: 1.45,
                        cursor: "pointer",
                      }}
                    >
                      {replyQuote && (
                        <div
                          style={{
                            fontSize: 11,
                            padding: "4px 8px",
                            marginBottom: 6,
                            borderRadius: 6,
                            borderLeft: "2.5px solid var(--accent)",
                            background: "var(--bg-surface)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <strong>{replyQuote.author}</strong>: {replyQuote.body}
                        </div>
                      )}
                      {renderFormattedBody(m.body, {
                        currentUsername,
                        onOpenIncidentById,
                        onMentionClick: insertMention,
                      })}
                    </div>

                    {Object.keys(grouped).length > 0 && (
                      <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                        {Object.entries(grouped).map(([emoji, users]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSingleUserReaction(m.id, emoji);
                            }}
                            title={users.join(", ")}
                            style={{
                              width: "auto",
                              padding: "1px 7px",
                              borderRadius: 999,
                              fontSize: 11,
                              border:
                                myEmoji === emoji
                                  ? "1px solid var(--accent)"
                                  : "1px solid var(--border-strong)",
                              background:
                                myEmoji === emoji
                                  ? "var(--accent-soft)"
                                  : "var(--bg-surface)",
                              color: "var(--text-primary)",
                              cursor: "pointer",
                            }}
                          >
                            {emoji} {users.length}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {replyingTo && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "6px 10px",
              marginBottom: 8,
              borderRadius: 8,
              background: "var(--bg-subtle)",
              borderLeft: "3px solid var(--accent)",
              fontSize: 12,
              color: "var(--text-secondary)",
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              Replying to <strong>{replyingTo.author}</strong>: {replyingTo.body}
            </span>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              style={{ ...btnOutlineStyle, padding: "2px 8px" }}
            >
              Cancel
            </button>
          </div>
        )}

        <form onSubmit={handleSend} style={{ display: "flex", gap: 8 }}>
          <input
            ref={inputRef}
            type="text"
            placeholder="Type something..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            style={{ ...inputLightStyle, flex: 1, padding: "10px 12px" }}
          />
          <button
            type="submit"
            disabled={sending || !body.trim()}
            style={{
              width: "auto",
              padding: "10px 16px",
              borderRadius: 9,
              border: "none",
              background: "var(--accent)",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {sending ? "..." : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}

const avatarStyle = {
  width: 34,
  height: 34,
  borderRadius: 9,
  background: "var(--nat-leaf)",
  border: "1px solid var(--nat-mint)",
  color: "var(--nat-deep)",
  fontWeight: 700,
  fontSize: 12,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};

const inputLightStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "7px 10px",
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-subtle)",
  color: "var(--text-primary)",
  fontSize: 13,
};

const btnOutlineStyle = {
  width: "auto",
  padding: "6px 10px",
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-surface)",
  color: "var(--text-primary)",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
};