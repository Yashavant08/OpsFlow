import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "./context/WorkspaceContext.jsx";
import { apiFetch, extractApiError } from "./api/client.js";
import { formatSlaBadge } from "./utils/sla.js";
import ConflictModal from "./components/ConflictModal.jsx";
import LoginCard from "./components/LoginCard.jsx";
import WorkspaceSwitcher from "./components/WorkspaceSwitcher.jsx";
import NotificationBell from "./components/NotificationBell.jsx";
import IncidentCreateForm from "./components/IncidentCreateForm.jsx";
import IncidentTable from "./components/IncidentTable.jsx";
import IncidentDetailPanel from "./components/IncidentDetailPanel.jsx";
import KanbanBoard from "./components/KanbanBoard.jsx";
import SlaCalendar from "./components/SlaCalendar.jsx";
import TeamMembersPanel from "./components/TeamMembersPanel.jsx";
import WorkspaceChatPanel from "./components/WorkspaceChatPanel.jsx";
import AnalyticsPanel from "./components/AnalyticsPanel.jsx";
import "./App.css";

const NAV_ITEMS = [
  { id: "kanban", label: "Board (Kanban)" },
  { id: "table", label: "Issues (Table)" },
  { id: "calendar", label: "SLA Calendar" },
  { id: "analytics", label: "Analytics & Export" },
  { id: "team", label: "Team Members" },
  { id: "chat", label: "Team Chat" },
];

function getSyncStorageKey(slug) {
  return `opsflow_last_sync_${slug || "default"}`;
}

function readStoredSyncTime(slug) {
  try {
    const raw = sessionStorage.getItem(getSyncStorageKey(slug));
    const parsed = raw ? Number(raw) : null;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSyncTime(slug, ts) {
  try {
    sessionStorage.setItem(getSyncStorageKey(slug), String(ts));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function normalizeNotification(item) {
  const kind = (item?.kind || "MESSAGE").toUpperCase();
  const read = Boolean(item?.is_read ?? item?.read ?? false);
  const isAlert = !read && (kind === "MENTION" || kind === "MESSAGE");
  return {
    ...item,
    kind,
    read,
    isAlert,
  };
}

function isAbortedResponse(res, signal) {
  return Boolean(signal?.aborted || res?.aborted || res?.status === 499);
}

export default function App() {
  const {
    workspaces,
    activeWorkspace,
    activeSlug,
    workspaceRole,
    loadingWorkspaces,
    setActiveWorkspaceSlug,
    refreshWorkspaces,
    clearWorkspaces,
  } = useWorkspace();

  const [user, setUser] = useState(null);
  const [usersList, setUsersList] = useState([]);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [csrfToken, setCsrfToken] = useState("");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [authError, setAuthError] = useState("");
  const [actionError, setActionError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  const [incidents, setIncidents] = useState([]);
  const [loadingIncidents, setLoadingIncidents] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [breachedOnly, setBreachedOnly] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [issueType, setIssueType] = useState("INCIDENT");
  const [priority, setPriority] = useState("P2");
  const [category, setCategory] = useState("SOFTWARE");
  const [severity, setSeverity] = useState("P3");
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [selectedIncident, setSelectedIncident] = useState(null);
  const [detailConflict, setDetailConflict] = useState(null);
  const [comments, setComments] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [viewMode, setViewMode] = useState("kanban");

  const [lastSyncedAt, setLastSyncedAt] = useState(() =>
    readStoredSyncTime(activeSlug)
  );
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [chatSyncTick, setChatSyncTick] = useState(0);
  const syncChannelRef = useRef(null);
  const incidentFetchControllerRef = useRef(null);
  const detailFetchControllerRef = useRef(null);

  const role = (workspaceRole || user?.role || "").toUpperCase();
  const canAssign = role === "ADMIN";
  const canClose = role === "ADMIN";
  const canEscalate = role === "ADMIN" || role === "RESPONDER";
  const canResolve = role === "ADMIN" || role === "RESPONDER";
  const canChangeStatus = role === "ADMIN" || role === "RESPONDER";

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [notifications, setNotifications] = useState([]);

  const hasAlertNotifications = notifications.some((n) => n.isAlert);

  function switchView(nextView) {
    setViewMode(nextView);
    setActionError("");
    if (nextView === "team" || nextView === "analytics") {
      detailFetchControllerRef.current?.abort();
      setSelectedIncident(null);
      setDetailConflict(null);
    }
  }

  function pushNotification(item) {
    const normalized = normalizeNotification({
      id: item?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: item?.kind || "MESSAGE",
      is_read: false,
      ...item,
    });
    setNotifications((prev) => [normalized, ...prev].slice(0, 30));
  }

  const fetchNotifications = useCallback(
    async (wsSlug = activeSlug, signal) => {
      if (!wsSlug) {
        setNotifications([]);
        return;
      }
      try {
        const res = await apiFetch(
          `/workspaces/${encodeURIComponent(wsSlug)}/notifications/`,
          signal ? { signal } : {}
        );
        if (isAbortedResponse(res, signal)) return;
        if (res.ok && Array.isArray(res.data)) {
          setNotifications(res.data.map(normalizeNotification));
        }
      } catch {
        // Ignore transient network errors during polling
      }
    },
    [activeSlug]
  );

  async function handleMarkAllNotificationsRead() {
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read: true, is_read: true, isAlert: false }))
    );
    if (!activeSlug) return;
    await apiFetch(
      `/workspaces/${encodeURIComponent(activeSlug)}/notifications/read/`,
      { method: "POST" },
      csrfToken
    );
  }

  const recordSyncTime = useCallback(
    (ts = Date.now(), wsSlug = activeSlug) => {
      setLastSyncedAt(ts);
      writeStoredSyncTime(wsSlug, ts);
    },
    [activeSlug]
  );

  const broadcastWorkspaceSync = useCallback(
    (wsSlug = activeSlug) => {
      if (!wsSlug) return;
      syncChannelRef.current?.postMessage({
        workspaceSlug: wsSlug,
        ts: Date.now(),
      });
    },
    [activeSlug]
  );

  async function refreshCsrfToken() {
    const { ok, data } = await apiFetch("/auth/csrf/");
    if (ok && data?.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
  }

  const fetchUsers = useCallback(
    async (wsSlug = activeSlug, signal) => {
      try {
        const query = wsSlug ? `?workspace=${encodeURIComponent(wsSlug)}` : "";
        const res = await apiFetch(
          `/users/${query}`,
          signal ? { signal } : {}
        );
        if (isAbortedResponse(res, signal)) return;
        setUsersList(res.ok && Array.isArray(res.data) ? res.data : []);
      } catch {
        if (!signal?.aborted) setUsersList([]);
      }
    },
    [activeSlug]
  );

  async function fetchCurrentUser() {
    setCheckingAuth(true);
    try {
      await refreshCsrfToken();

      const { ok, data } = await apiFetch("/auth/me/");
      if (ok && data) {
        setUser(data);
        setViewMode("kanban");
        await refreshWorkspaces();
      } else {
        setUser(null);
        clearWorkspaces();
      }
    } catch {
      setUser(null);
      clearWorkspaces();
    } finally {
      setCheckingAuth(false);
    }
  }

  const fetchIncidents = useCallback(
    async (wsSlug = activeSlug, { silent = false, signal } = {}) => {
      if (!silent) setLoadingIncidents(true);
      try {
        const params = new URLSearchParams();
        if (wsSlug) params.append("workspace", wsSlug);
        if (statusFilter) params.append("status", statusFilter);
        if (severityFilter) params.append("severity", severityFilter);
        if (breachedOnly) params.append("breached", "true");

        const query = params.toString() ? `?${params.toString()}` : "";
        const res = await apiFetch(
          `/incidents/${query}`,
          signal ? { signal } : {}
        );

        if (isAbortedResponse(res, signal)) return;

        if (res.ok) {
          setIncidents(Array.isArray(res.data) ? res.data : []);
          recordSyncTime(Date.now(), wsSlug);
        } else if (!silent && (res.status === 403 || res.status === 404)) {
          setIncidents([]);
          setActionError("Access denied for this workspace.");
        } else if (!silent) {
          setIncidents([]);
        }
      } finally {
        if (!silent && !signal?.aborted) setLoadingIncidents(false);
      }
    },
    [activeSlug, statusFilter, severityFilter, breachedOnly, recordSyncTime]
  );

  const openIncidentDetails = useCallback(
    async (incident, shouldScroll = false) => {
      if (!incident?.id) return;
      detailFetchControllerRef.current?.abort();
      const controller = new AbortController();
      detailFetchControllerRef.current = controller;

      setSelectedIncident(incident);
      setDetailConflict(null);
      setLoadingDetails(true);
      setActionError("");

      if (shouldScroll) {
        setTimeout(() => {
          document
            .getElementById("incident-detail-panel")
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 50);
      }

      try {
        const [detailRes, commentsRes, logsRes] = await Promise.all([
          apiFetch(`/incidents/${incident.id}/`, { signal: controller.signal }),
          apiFetch(`/incidents/${incident.id}/comments/`, {
            signal: controller.signal,
          }),
          apiFetch(`/incidents/${incident.id}/audit-logs/`, {
            signal: controller.signal,
          }),
        ]);

        if (
          controller.signal.aborted ||
          [detailRes, commentsRes, logsRes].some((r) =>
            isAbortedResponse(r, controller.signal)
          )
        ) {
          return;
        }

        if (
          detailRes.status === 403 ||
          commentsRes.status === 403 ||
          logsRes.status === 403
        ) {
          setComments([]);
          setAuditLogs([]);
          setActionError(
            "You are not allowed to view details for this incident."
          );
          return;
        }

        if (detailRes.ok && detailRes.data) {
          setSelectedIncident(detailRes.data);
        }

        setComments(
          commentsRes.ok && Array.isArray(commentsRes.data)
            ? commentsRes.data
            : []
        );
        setAuditLogs(
          logsRes.ok && Array.isArray(logsRes.data) ? logsRes.data : []
        );
      } finally {
        if (detailFetchControllerRef.current === controller) {
          setLoadingDetails(false);
        }
      }
    },
    []
  );

  function handleOpenIncidentById(id) {
    const found = incidents.find((item) => item.id === id);
    if (found) {
      openIncidentDetails(found, true);
    } else {
      setActionError(
        `Incident #${id} current workspace ya active filters mein nahi mila.`
      );
    }
  }

  useEffect(() => {
    fetchCurrentUser();
    return () => {
      incidentFetchControllerRef.current?.abort();
      detailFetchControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "Escape") {
        if (showCreateModal) setShowCreateModal(false);
        else if (detailConflict) setDetailConflict(null);
        else if (selectedIncident) {
          detailFetchControllerRef.current?.abort();
          setSelectedIncident(null);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCreateModal, detailConflict, selectedIncident]);

  useEffect(() => {
    setLastSyncedAt(readStoredSyncTime(activeSlug));
    if (!user) return;

    incidentFetchControllerRef.current?.abort();
    detailFetchControllerRef.current?.abort();
    const controller = new AbortController();
    incidentFetchControllerRef.current = controller;

    setSelectedIncident(null);
    setDetailConflict(null);
    setActionError("");
    fetchIncidents(activeSlug, { signal: controller.signal });
    fetchNotifications(activeSlug, controller.signal);

    if (role === "ADMIN") {
      fetchUsers(activeSlug, controller.signal);
    } else {
      setUsersList([]);
    }

    return () => controller.abort();
  }, [
    user,
    activeSlug,
    role,
    statusFilter,
    severityFilter,
    breachedOnly,
    fetchIncidents,
    fetchNotifications,
    fetchUsers,
  ]);

  // Smart polling for multi-device live sync
  useEffect(() => {
    if (!user) return;

    const intervalId = setInterval(() => {
      if (
        document.hidden ||
        updatingId ||
        commentText.trim() ||
        showCreateModal ||
        detailConflict ||
        viewMode === "team" ||
        viewMode === "analytics"
      ) {
        return;
      }
      fetchIncidents(activeSlug, { silent: true });
      fetchNotifications(activeSlug);
      if (viewMode === "chat") {
        setChatSyncTick((prev) => prev + 1);
      }
    }, 15000);

    return () => clearInterval(intervalId);
  }, [
    user,
    activeSlug,
    statusFilter,
    severityFilter,
    breachedOnly,
    updatingId,
    commentText,
    showCreateModal,
    detailConflict,
    viewMode,
    fetchIncidents,
    fetchNotifications,
  ]);

  // Cross-tab BroadcastChannel + focus/visibility instant sync + 1s age ticker
  useEffect(() => {
    if (!user) return;

    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("opsflow_live_sync")
        : null;
    syncChannelRef.current = channel;

    const onMessage = (event) => {
      if (event?.data?.workspaceSlug === activeSlug) {
        fetchIncidents(activeSlug, { silent: true });
        fetchNotifications(activeSlug);
        setChatSyncTick((prev) => prev + 1);
      }
    };
    channel?.addEventListener("message", onMessage);

    const onFocusOrVisible = () => {
      if (
        !document.hidden &&
        !updatingId &&
        !commentText.trim() &&
        !showCreateModal &&
        !detailConflict
      ) {
        fetchIncidents(activeSlug, { silent: true });
        fetchNotifications(activeSlug);
        setChatSyncTick((prev) => prev + 1);
      }
    };

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    const clockId = setInterval(() => setNowTick(Date.now()), 1000);

    return () => {
      channel?.removeEventListener("message", onMessage);
      channel?.close();
      syncChannelRef.current = null;
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      clearInterval(clockId);
    };
  }, [
    user,
    activeSlug,
    statusFilter,
    severityFilter,
    breachedOnly,
    updatingId,
    commentText,
    showCreateModal,
    detailConflict,
    fetchIncidents,
    fetchNotifications,
  ]);

  function clearFilters() {
    setSearchQuery("");
    setStatusFilter("");
    setSeverityFilter("");
    setTeamFilter("");
    setBreachedOnly(false);
  }

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setLoggingIn(true);

    try {
      const { ok, data } = await apiFetch(
        "/auth/login/",
        {
          method: "POST",
          body: JSON.stringify({ username, password }),
        },
        csrfToken
      );

      if (ok) {
        setUser(data);
        setViewMode("kanban");
        setUsername("");
        setPassword("");
        await refreshCsrfToken();
        await refreshWorkspaces();
      } else {
        setAuthError(extractApiError(data, "Login failed"));
      }
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    incidentFetchControllerRef.current?.abort();
    detailFetchControllerRef.current?.abort();
    await apiFetch("/auth/logout/", { method: "POST" }, csrfToken);
    setUser(null);
    setViewMode("kanban");
    setUsersList([]);
    setIncidents([]);
    setSelectedIncident(null);
    setDetailConflict(null);
    setComments([]);
    setAuditLogs([]);
    setActionError("");
    setShowCreateModal(false);
    setLastSyncedAt(null);
    setNotifications([]);
    setNewEmail("");
    setNewPassword("");
    setCreateIfMissing(true);
    clearWorkspaces();
    await refreshCsrfToken();
  }

  async function handleCreateIncident(e) {
    e.preventDefault();
    setMessage("");
    setActionError("");
    setCreating(true);

    try {
      const payload = {
        title,
        description,
        issue_type: issueType,
        priority,
        category,
        severity,
        ...(activeWorkspace?.id ? { workspace_id: activeWorkspace.id } : {}),
      };

      const { ok, data } = await apiFetch(
        "/incidents/",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
        csrfToken
      );

      if (ok) {
        const autoTag =
          data.status === "ESCALATED" ? " • Auto-Escalated (P1)" : "";
        setTitle("");
        setDescription("");
        setIssueType("INCIDENT");
        setPriority("P2");
        setMessage(
          `${data.issue_key || `Incident #${data.id}`} created (${data.severity})${autoTag}`
        );
        setShowCreateModal(false);
        await fetchIncidents(activeSlug);
        fetchNotifications(activeSlug);
        broadcastWorkspaceSync(activeSlug);
      } else {
        setMessage(
          extractApiError(data, "Failed to create incident. Check fields.")
        );
      }
    } finally {
      setCreating(false);
    }
  }

  const handlePatchIncident = useCallback(
    async (id, payload) => {
      setActionError("");
      setUpdatingId(id);

      try {
        const { ok, status: httpStatus, data } = await apiFetch(
          `/incidents/${id}/`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
          csrfToken
        );

        if (httpStatus === 409) {
          const conflictPayload = {
            ...(data || {}),
            incidentId: id,
            draftPayload: payload,
          };
          setDetailConflict(conflictPayload);
          return { conflict: true, data: conflictPayload };
        }

        if (ok) {
          setDetailConflict(null);
          setIncidents((prev) =>
            prev.map((item) => (item.id === id ? data : item))
          );
          recordSyncTime(Date.now(), activeSlug);
          broadcastWorkspaceSync(activeSlug);

          if (selectedIncident && selectedIncident.id === id) {
            await openIncidentDetails(data, false);
          }
          return { conflict: false, data };
        }

        setActionError(extractApiError(data, "Failed to update incident."));
        await fetchIncidents(activeSlug);
        return { conflict: false, data };
      } finally {
        setUpdatingId(null);
      }
    },
    [
      csrfToken,
      activeSlug,
      selectedIncident,
      recordSyncTime,
      broadcastWorkspaceSync,
      openIncidentDetails,
      fetchIncidents,
    ]
  );

  const handleReloadLatestIncident = useCallback(
    async (incidentId, latestFromConflict) => {
      const targetId = incidentId ?? latestFromConflict?.id;
      setDetailConflict(null);
      const target = latestFromConflict || { id: targetId };

      if (latestFromConflict && targetId) {
        setSelectedIncident(latestFromConflict);
        setIncidents((prev) =>
          prev.map((item) => (item.id === targetId ? latestFromConflict : item))
        );
      }

      if (target?.id) {
        await openIncidentDetails(target, false);
      }
      await fetchIncidents(activeSlug, { silent: true });
    },
    [activeSlug, openIncidentDetails, fetchIncidents]
  );

  async function handleDeleteIncident(incident) {
    if (!incident) return;
    const label = incident.issue_key || `Incident #${incident.id}`;
    if (!window.confirm(`Delete ${label} (${incident.title})?`)) {
      return;
    }

    setActionError("");
    setMessage("");
    setUpdatingId(incident.id);

    try {
      const { ok, data } = await apiFetch(
        `/incidents/${incident.id}/`,
        { method: "DELETE" },
        csrfToken
      );

      if (ok) {
        setIncidents((prev) => prev.filter((item) => item.id !== incident.id));
        if (selectedIncident?.id === incident.id) {
          detailFetchControllerRef.current?.abort();
          setSelectedIncident(null);
          setDetailConflict(null);
          setComments([]);
          setAuditLogs([]);
        }
        setMessage(`${label} deleted`);
        recordSyncTime(Date.now(), activeSlug);
        broadcastWorkspaceSync(activeSlug);
      } else {
        setActionError(extractApiError(data, "Failed to delete incident."));
      }
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleAddComment(e) {
    e.preventDefault();
    if (!commentText.trim() || !selectedIncident) return;
    setActionError("");

    const { ok, data } = await apiFetch(
      `/incidents/${selectedIncident.id}/comments/`,
      {
        method: "POST",
        body: JSON.stringify({ message: commentText.trim() }),
      },
      csrfToken
    );

    if (ok) {
      setCommentText("");
      await openIncidentDetails(selectedIncident, false);
      broadcastWorkspaceSync(activeSlug);
    } else {
      setActionError(extractApiError(data, "Failed to post comment."));
    }
  }

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((item) => {
      if (teamFilter && (item.category || "").toUpperCase() !== teamFilter) {
        return false;
      }
      if (!q) return true;
      const assigneeName =
        item.assignee?.username || item.assignee_username || "";
      return (
        String(item.id).includes(q) ||
        (item.issue_key || "").toLowerCase().includes(q) ||
        (item.title || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q) ||
        (item.category || "").toLowerCase().includes(q) ||
        (item.issue_type || "").toLowerCase().includes(q) ||
        assigneeName.toLowerCase().includes(q)
      );
    });
  }, [incidents, searchQuery, teamFilter]);

  if (checkingAuth) {
    return <div style={{ padding: 24 }}>Checking session...</div>;
  }

  if (!user) {
    return (
      <LoginCard
        username={username}
        password={password}
        loading={loggingIn}
        error={authError}
        onUsernameChange={setUsername}
        onPasswordChange={setPassword}
        onSubmit={handleLogin}
      />
    );
  }

  const totalCount = filteredIncidents.length;
  const escalatedCount = filteredIncidents.filter(
    (i) => i.status === "ESCALATED"
  ).length;
  const breachedCount = filteredIncidents.filter(
    (i) => i.is_sla_breached
  ).length;

  const secondsAgo = lastSyncedAt
    ? Math.max(0, Math.floor((nowTick - lastSyncedAt) / 1000))
    : null;

  const hideIncidentFilters =
    viewMode === "team" || viewMode === "chat" || viewMode === "analytics";

  const showDetailDrawer =
    viewMode !== "team" && viewMode !== "analytics" && Boolean(selectedIncident);

  return (
    <div className="jira-shell">
      <aside className="jira-sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">OF</div>
          <div>
            <div className="brand-title">OpsFlow</div>
            <div className="brand-sub">
              {activeWorkspace ? activeWorkspace.name : "No Workspace"}
            </div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Workspace Views">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${viewMode === item.id ? "active" : ""}`}
              onClick={() => switchView(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <strong>{user.username}</strong>
            <span>{role || "MEMBER"}</span>
          </div>
        </div>
      </aside>

      <div className="jira-main">
        <header className="app-header">
          <div className="header-brand">
            <h1>OpsFlow Command Center</h1>
            <small className="header-meta">
              <span>
                <strong>{user.username}</strong> ({role})
              </span>
              {secondsAgo !== null && (
                <span className="live-pill">
                  <span className="live-dot" />
                  Live • Synced {secondsAgo}s ago
                </span>
              )}
              {message && <span className="toast-inline">{message}</span>}
            </small>
          </div>

          <div className="header-actions">
            <button
              type="button"
              disabled={!activeWorkspace}
              onClick={() => {
                setMessage("");
                setShowCreateModal(true);
              }}
            >
              + Create
            </button>

            <div className={`notif-bell ${hasAlertNotifications ? "has-alert" : ""}`}>
              <NotificationBell
                notifications={notifications}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onClear={() => setNotifications([])}
              />
            </div>

            <WorkspaceSwitcher
              workspaces={workspaces}
              activeSlug={activeSlug}
              loadingWorkspaces={loadingWorkspaces}
              onChange={setActiveWorkspaceSlug}
              onLogout={handleLogout}
            />
          </div>
        </header>

        {viewMode !== "analytics" && (
          <div className="stats-grid">
            <div className="stat-card">
              <span className="stat-label">Total Shown</span>
              <span className="stat-value">{totalCount}</span>
            </div>
            <div className="stat-card warning">
              <span className="stat-label">Escalated</span>
              <span className="stat-value">{escalatedCount}</span>
            </div>
            <div className="stat-card danger">
              <span className="stat-label">SLA Breached</span>
              <span className="stat-value">{breachedCount}</span>
            </div>
          </div>
        )}

        {!hideIncidentFilters && (
          <>
            <div className="filters-bar">
              <input
                type="text"
                placeholder="Search ID, key, title, assignee..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ minWidth: 220 }}
              />

              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
              >
                <option value="">All Teams</option>
                <option value="SOFTWARE">Backend / Frontend (SOFTWARE)</option>
                <option value="NETWORK">SRE / Infra (NETWORK)</option>
                <option value="SECURITY">Security</option>
                <option value="HARDWARE">Hardware / Ops</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="OPEN">OPEN</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="ESCALATED">ESCALATED</option>
                <option value="RESOLVED">RESOLVED</option>
                <option value="CLOSED">CLOSED</option>
              </select>

              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
              >
                <option value="">All Severities</option>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
                <option value="P3">P3</option>
                <option value="P4">P4</option>
              </select>

              <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={breachedOnly}
                  onChange={(e) => setBreachedOnly(e.target.checked)}
                />
                SLA Breached Only
              </label>

              <button
                type="button"
                className="btn-secondary"
                onClick={() => fetchIncidents(activeSlug)}
              >
                Refresh
              </button>

              {(searchQuery ||
                statusFilter ||
                severityFilter ||
                teamFilter ||
                breachedOnly) && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={clearFilters}
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="view-switcher">
              <button
                type="button"
                className={viewMode === "kanban" ? "" : "btn-secondary"}
                onClick={() => switchView("kanban")}
              >
                Kanban Board
              </button>
              <button
                type="button"
                className={viewMode === "table" ? "" : "btn-secondary"}
                onClick={() => switchView("table")}
              >
                Table View
              </button>
              <button
                type="button"
                className={viewMode === "calendar" ? "" : "btn-secondary"}
                onClick={() => switchView("calendar")}
              >
                SLA Calendar
              </button>
            </div>
          </>
        )}

        {actionError && (
          <p style={{ color: "#a96a58", marginTop: 0, marginBottom: 12 }}>
            {actionError}
          </p>
        )}

        {viewMode === "team" ? (
          <TeamMembersPanel
            workspaceSlug={activeSlug}
            workspaceName={activeWorkspace?.name}
            csrfToken={csrfToken}
            currentUsername={user.username}
            isAdmin={role === "ADMIN"}
            newEmail={newEmail}
            newPassword={newPassword}
            createIfMissing={createIfMissing}
            onNewEmailChange={setNewEmail}
            onNewPasswordChange={setNewPassword}
            onCreateIfMissingChange={setCreateIfMissing}
            onMembersChanged={() => {
              if (role === "ADMIN") fetchUsers(activeSlug);
            }}
          />
        ) : viewMode === "chat" ? (
          <WorkspaceChatPanel
            workspaceSlug={activeSlug}
            workspaceName={activeWorkspace?.name}
            csrfToken={csrfToken}
            currentUsername={user.username}
            incidents={filteredIncidents}
            syncTick={chatSyncTick}
            onMessageSent={() => {
              broadcastWorkspaceSync(activeSlug);
              fetchNotifications(activeSlug);
            }}
            onOpenIncidentById={handleOpenIncidentById}
            onNotify={pushNotification}
          />
        ) : viewMode === "analytics" ? (
          <AnalyticsPanel workspaceSlug={activeSlug} />
        ) : viewMode === "table" ? (
          <IncidentTable
            incidents={filteredIncidents}
            loading={loadingIncidents}
            usersList={usersList}
            updatingId={updatingId}
            canAssign={canAssign}
            canClose={canClose}
            canEscalate={canEscalate}
            canResolve={canResolve}
            canChangeStatus={canChangeStatus}
            onPatch={handlePatchIncident}
            onSelect={openIncidentDetails}
          />
        ) : viewMode === "kanban" ? (
          <KanbanBoard
            incidents={filteredIncidents}
            loading={loadingIncidents}
            updatingId={updatingId}
            canChangeStatus={canChangeStatus}
            canClose={canClose}
            onPatch={handlePatchIncident}
            onSelect={openIncidentDetails}
          />
        ) : (
          <SlaCalendar
            incidents={filteredIncidents}
            loading={loadingIncidents}
            onSelect={openIncidentDetails}
          />
        )}

        {showDetailDrawer && (
          <IncidentDetailPanel
            incident={selectedIncident}
            incidents={incidents}
            csrfToken={csrfToken}
            currentUsername={user.username}
            comments={comments}
            auditLogs={auditLogs}
            commentText={commentText}
            loadingDetails={loadingDetails}
            formatSlaBadge={formatSlaBadge}
            canEdit={canChangeStatus}
            canDelete={role === "ADMIN"}
            updating={updatingId === selectedIncident?.id}
            conflict={detailConflict}
            onClearConflict={() => setDetailConflict(null)}
            onReloadLatest={handleReloadLatestIncident}
            onSelectIssue={(item) => openIncidentDetails(item, true)}
            onCommentTextChange={setCommentText}
            onAddComment={handleAddComment}
            onSaveEdit={handlePatchIncident}
            onDelete={handleDeleteIncident}
            onClose={() => {
              detailFetchControllerRef.current?.abort();
              setSelectedIncident(null);
              setDetailConflict(null);
            }}
          />
        )}
      </div>

      <ConflictModal
        conflict={detailConflict}
        updating={Boolean(updatingId)}
        onKeepEditing={() => setDetailConflict(null)}
        onReloadLatest={(latest) =>
          handleReloadLatestIncident(
            latest?.id ?? detailConflict?.latest?.id ?? selectedIncident?.id,
            latest
          )
        }
        onRetryOnLatestVersion={handlePatchIncident}
      />

      {showCreateModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCreateModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Create Incident</h3>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowCreateModal(false)}
              >
                Close
              </button>
            </div>
            <IncidentCreateForm
              title={title}
              description={description}
              issueType={issueType}
              priority={priority}
              category={category}
              severity={severity}
              creating={creating}
              disabled={!activeWorkspace}
              message={message}
              onTitleChange={setTitle}
              onDescriptionChange={setDescription}
              onIssueTypeChange={setIssueType}
              onPriorityChange={setPriority}
              onCategoryChange={setCategory}
              onSeverityChange={setSeverity}
              onSubmit={handleCreateIncident}
            />
          </div>
        </div>
      )}
    </div>
  );
}