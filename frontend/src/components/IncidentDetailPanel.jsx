import { useEffect, useState } from "react";
import { apiFetch, extractApiError } from "../api/client.js";
import { formatSlaBadge } from "../utils/sla";
import { useIncidentPresence } from "../hooks/useIncidentPresence";

const ISSUE_TYPE_LABELS = {
  INCIDENT: "Incident",
  BUG: "Bug",
  TASK: "Task",
  SERVICE_REQUEST: "Service Request",
};

export default function IncidentDetailPanel({
  incident,
  incidents = [],
  csrfToken = "",
  currentUsername = "",
  loadingDetails,
  comments,
  auditLogs,
  commentText,
  canEdit = false,
  canDelete = false,
  updating = false,
  conflict = null,
  onClearConflict,
  onReloadLatest,
  onSelectIssue,
  onCommentTextChange,
  onAddComment,
  onSaveEdit,
  onDelete,
  onClose,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftIssueType, setDraftIssueType] = useState("INCIDENT");
  const [draftPriority, setDraftPriority] = useState("P2");
  const [draftCategory, setDraftCategory] = useState("SOFTWARE");
  const [draftSeverity, setDraftSeverity] = useState("P3");
  const [draftEnvironment, setDraftEnvironment] = useState("");
  const [draftStepsToReproduce, setDraftStepsToReproduce] = useState("");
  const [draftExpectedBehavior, setDraftExpectedBehavior] = useState("");
  const [draftActualBehavior, setDraftActualBehavior] = useState("");
  const [draftRequestType, setDraftRequestType] = useState("");
  const [draftApprovalStatus, setDraftApprovalStatus] = useState("NOT_REQUIRED");

  const [linksData, setLinksData] = useState({
    outgoing: [],
    incoming: [],
    subtasks: [],
  });
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkRelation, setLinkRelation] = useState("BLOCKS");
  const [linkError, setLinkError] = useState("");
  const [savingLink, setSavingLink] = useState(false);

  const viewers = useIncidentPresence(
    incident?.id,
    isEditing,
    Boolean(incident?.id),
    csrfToken
  );
  const others = viewers.filter((v) => v.username !== currentUsername);
  const editors = others.filter((v) => v.mode === "editing");

  function syncDraftFromIncident(item) {
    if (!item) return;
    setDraftTitle(item.title || "");
    setDraftDescription(item.description || "");
    setDraftIssueType(item.issue_type || "INCIDENT");
    setDraftPriority(item.priority || "P2");
    setDraftCategory(item.category || "SOFTWARE");
    setDraftSeverity(item.severity || "P3");
    setDraftEnvironment(item.environment || "");
    setDraftStepsToReproduce(item.steps_to_reproduce || "");
    setDraftExpectedBehavior(item.expected_behavior || "");
    setDraftActualBehavior(item.actual_behavior || "");
    setDraftRequestType(item.request_type || "");
    setDraftApprovalStatus(item.approval_status || "NOT_REQUIRED");
  }

  async function loadLinksAndSubtasks(itemId) {
    if (!itemId) return;
    const { ok, data } = await apiFetch(`/incidents/${itemId}/links/`);
    if (ok && data) {
      setLinksData({
        outgoing: Array.isArray(data.outgoing) ? data.outgoing : [],
        incoming: Array.isArray(data.incoming) ? data.incoming : [],
        subtasks: Array.isArray(data.subtasks) ? data.subtasks : [],
      });
    }
  }

  useEffect(() => {
    if (!incident) return;
    setIsEditing(false);
    setLinkError("");
    setLinkTargetId("");
    syncDraftFromIncident(incident);
    loadLinksAndSubtasks(incident.id);
  }, [incident]);

  if (!incident) return null;

  const activeType = isEditing ? draftIssueType : incident.issue_type || "INCIDENT";
  const displayKey = incident.issue_key || `#${incident.id}`;

  async function handleEditSubmit(e) {
    e.preventDefault();
    if (!onSaveEdit) return;

    const payload = {
      title: draftTitle.trim(),
      description: draftDescription.trim(),
      issue_type: draftIssueType,
      priority: draftPriority,
      category: draftCategory,
      severity: draftSeverity,
      environment: draftEnvironment.trim(),
      steps_to_reproduce: draftStepsToReproduce.trim(),
      expected_behavior: draftExpectedBehavior.trim(),
      actual_behavior: draftActualBehavior.trim(),
      request_type: draftRequestType.trim(),
      approval_status: draftApprovalStatus,
      version: incident.version ?? 1,
    };

    const result = await onSaveEdit(incident.id, payload);
    if (result?.conflict) {
      setIsEditing(true);
      return;
    }
    setIsEditing(false);
  }

  function handleReloadLatestClick() {
    const latest = conflict?.latest;
    if (latest) {
      syncDraftFromIncident(latest);
    }
    if (onReloadLatest) {
      onReloadLatest(incident.id, latest);
    }
    onClearConflict?.();
  }

  async function handleCreateLink(e) {
    e.preventDefault();
    if (!incident?.id || !linkTargetId) return;
    setSavingLink(true);
    setLinkError("");
    try {
      const { ok, data } = await apiFetch(
        `/incidents/${incident.id}/links/`,
        {
          method: "POST",
          body: JSON.stringify({
            target: Number(linkTargetId),
            relation: linkRelation,
          }),
        },
        csrfToken
      );
      if (!ok) {
        setLinkError(extractApiError(data, "Failed to link issue."));
        return;
      }
      setLinkTargetId("");
      await loadLinksAndSubtasks(incident.id);
    } finally {
      setSavingLink(false);
    }
  }

  async function handleDeleteLink(linkId) {
    if (!incident?.id || !linkId) return;
    const { ok } = await apiFetch(
      `/incidents/${incident.id}/links/${linkId}/`,
      { method: "DELETE" },
      csrfToken
    );
    if (ok) {
      await loadLinksAndSubtasks(incident.id);
    }
  }

  return (
    <section id="incident-detail-panel" className="panel" style={{ marginTop: 24 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 10,
        }}
      >
        <h3 style={{ margin: 0 }}>
          {displayKey}: {incident.title}
        </h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canEdit && (
            <button
              type="button"
              className="btn-secondary"
              disabled={updating}
              onClick={() => {
                onClearConflict?.();
                setIsEditing((prev) => !prev);
              }}
            >
              {isEditing ? "Cancel Edit" : "Edit"}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="btn-danger"
              disabled={updating}
              onClick={() => onDelete?.(incident)}
            >
              Delete
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {others.length > 0 && (
        <div className="presence-banner" role="status">
          {editors.length > 0 ? (
            <span>
              <strong>{editors.map((e) => e.username).join(", ")}</strong>{" "}
              {editors.length === 1 ? "is" : "are"} editing right now — save
              conflict possible.
            </span>
          ) : (
            <span>
              Also viewing:{" "}
              <strong>{others.map((v) => v.username).join(", ")}</strong>
            </span>
          )}
        </div>
      )}

      {conflict && (
        <div
          role="alert"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "10px 14px",
            marginBottom: 14,
            borderRadius: 8,
            background: "rgba(245, 158, 11, 0.14)",
            border: "1px solid rgba(245, 158, 11, 0.55)",
            color: "#fde68a",
            fontSize: 13,
          }}
        >
          <div>
            <strong>409 Conflict:</strong>{" "}
            {conflict.detail || "This item was updated by someone else."}
            {conflict.current_version != null && (
              <span> (Server v{conflict.current_version})</span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={handleReloadLatestClick}>
              Reload latest
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onClearConflict?.()}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div style={{ fontSize: 13, opacity: 0.9, marginBottom: 14 }}>
        <strong>Type:</strong> {ISSUE_TYPE_LABELS[activeType] || activeType} |{" "}
        <strong>Priority:</strong> {incident.priority || "P2"} |{" "}
        <strong>Category:</strong> {incident.category} |{" "}
        <strong>Severity:</strong> {incident.severity} |{" "}
        <strong>Status:</strong> {incident.status} |{" "}
        <strong>SLA:</strong> {formatSlaBadge(incident)}
        {incident.version != null && (
          <>
            {" "}
            | <strong>v{incident.version}</strong>
          </>
        )}
      </div>

      {incident.description && !isEditing && (
        <p style={{ marginTop: 0, marginBottom: 16, color: "#cbd5e1" }}>
          {incident.description}
        </p>
      )}

      {!isEditing &&
        (incident.environment ||
          incident.steps_to_reproduce ||
          incident.expected_behavior ||
          incident.actual_behavior ||
          incident.request_type) && (
          <div
            style={{
              display: "grid",
              gap: 6,
              padding: 12,
              marginBottom: 16,
              borderRadius: 8,
              background: "rgba(15, 23, 42, 0.55)",
              border: "1px solid rgba(148, 163, 184, 0.2)",
              fontSize: 13,
            }}
          >
            {incident.environment && (
              <div>
                <strong>Environment:</strong> {incident.environment}
              </div>
            )}
            {incident.steps_to_reproduce && (
              <div>
                <strong>Steps to Reproduce:</strong> {incident.steps_to_reproduce}
              </div>
            )}
            {incident.expected_behavior && (
              <div>
                <strong>Expected:</strong> {incident.expected_behavior}
              </div>
            )}
            {incident.actual_behavior && (
              <div>
                <strong>Actual:</strong> {incident.actual_behavior}
              </div>
            )}
            {incident.request_type && (
              <div>
                <strong>Request Type:</strong> {incident.request_type} (
                {incident.approval_status || "NOT_REQUIRED"})
              </div>
            )}
          </div>
        )}

      {isEditing && (
        <form
          onSubmit={handleEditSubmit}
          style={{
            display: "grid",
            gap: 10,
            padding: 14,
            marginBottom: 18,
            borderRadius: 10,
            background: "rgba(9, 14, 26, 0.7)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
          }}
        >
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="Issue title"
            required
          />
          <input
            type="text"
            value={draftDescription}
            onChange={(e) => setDraftDescription(e.target.value)}
            placeholder="Description"
          />
          <div className="form-grid" style={{ marginBottom: 0 }}>
            <select
              value={draftIssueType}
              onChange={(e) => setDraftIssueType(e.target.value)}
            >
              <option value="INCIDENT">INCIDENT</option>
              <option value="BUG">BUG</option>
              <option value="TASK">TASK</option>
              <option value="SERVICE_REQUEST">SERVICE_REQUEST</option>
            </select>
            <select
              value={draftPriority}
              onChange={(e) => setDraftPriority(e.target.value)}
            >
              <option value="P1">P1 - Critical</option>
              <option value="P2">P2 - High</option>
              <option value="P3">P3 - Medium</option>
              <option value="P4">P4 - Low</option>
            </select>
            <select
              value={draftCategory}
              onChange={(e) => setDraftCategory(e.target.value)}
            >
              <option value="SOFTWARE">SOFTWARE</option>
              <option value="HARDWARE">HARDWARE</option>
              <option value="NETWORK">NETWORK</option>
              <option value="SECURITY">SECURITY</option>
            </select>
            <select
              value={draftSeverity}
              onChange={(e) => setDraftSeverity(e.target.value)}
            >
              <option value="P1">P1</option>
              <option value="P2">P2</option>
              <option value="P3">P3</option>
              <option value="P4">P4</option>
            </select>
          </div>

          {draftIssueType === "BUG" && (
            <div style={{ display: "grid", gap: 8 }}>
              <input
                type="text"
                value={draftEnvironment}
                onChange={(e) => setDraftEnvironment(e.target.value)}
                placeholder="Environment (e.g. Chrome 131 / Windows / Prod)"
              />
              <textarea
                rows={2}
                value={draftStepsToReproduce}
                onChange={(e) => setDraftStepsToReproduce(e.target.value)}
                placeholder="Steps to reproduce"
              />
              <div className="form-grid" style={{ marginBottom: 0 }}>
                <input
                  type="text"
                  value={draftExpectedBehavior}
                  onChange={(e) => setDraftExpectedBehavior(e.target.value)}
                  placeholder="Expected behavior"
                />
                <input
                  type="text"
                  value={draftActualBehavior}
                  onChange={(e) => setDraftActualBehavior(e.target.value)}
                  placeholder="Actual behavior"
                />
              </div>
            </div>
          )}

          {draftIssueType === "SERVICE_REQUEST" && (
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <input
                type="text"
                value={draftRequestType}
                onChange={(e) => setDraftRequestType(e.target.value)}
                placeholder="Request type (e.g. VPN Access, Billing Refund)"
              />
              <select
                value={draftApprovalStatus}
                onChange={(e) => setDraftApprovalStatus(e.target.value)}
              >
                <option value="NOT_REQUIRED">NOT_REQUIRED</option>
                <option value="PENDING">PENDING</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={updating}>
              {updating ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      )}

      {loadingDetails ? (
        <p>Loading comments &amp; audit logs...</p>
      ) : (
        <>
          <div className="detail-grid">
            <div>
              <h4>Comments</h4>
              <form
                onSubmit={onAddComment}
                style={{ display: "flex", gap: 8, marginBottom: 12 }}
              >
                <input
                  type="text"
                  placeholder="Add a comment..."
                  value={commentText}
                  onChange={(e) => onCommentTextChange(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="submit">Post</button>
              </form>
              {comments.length === 0 ? (
                <p>No comments yet.</p>
              ) : (
                <ul style={{ paddingLeft: 18 }}>
                  {comments.map((c) => (
                    <li key={c.id} style={{ marginBottom: 8 }}>
                      <strong>{c.author?.username || "User"}:</strong>{" "}
                      {c.message || c.body}
                      {c.created_at && (
                        <div style={{ fontSize: 11, opacity: 0.7 }}>
                          {new Date(c.created_at).toLocaleString()}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4>Audit Logs</h4>
              {auditLogs.length === 0 ? (
                <p>No audit logs yet.</p>
              ) : (
                <ul style={{ paddingLeft: 18 }}>
                  {auditLogs.map((log) => (
                    <li key={log.id} style={{ marginBottom: 8 }}>
                      <strong>{log.action}:</strong> {log.detail}
                      {log.created_at && (
                        <div style={{ fontSize: 11, opacity: 0.7 }}>
                          {new Date(log.created_at).toLocaleString()}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div
            style={{
              marginTop: 20,
              paddingTop: 16,
              borderTop: "1px solid rgba(148,163,184,0.2)",
            }}
          >
            <h4>Issue Links &amp; Subtasks</h4>

            {linksData.subtasks.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <strong style={{ fontSize: 13 }}>Subtasks:</strong>
                <ul style={{ paddingLeft: 18, margin: "6px 0 0" }}>
                  {linksData.subtasks.map((st) => (
                    <li key={st.id} style={{ fontSize: 13, marginBottom: 4 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: "2px 8px", marginRight: 8 }}
                        onClick={() => onSelectIssue?.(st)}
                      >
                        {st.issue_key || `#${st.id}`}
                      </button>
                      {st.title} <em>({st.status})</em>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <form
              onSubmit={handleCreateLink}
              style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}
            >
              <select
                value={linkRelation}
                onChange={(e) => setLinkRelation(e.target.value)}
              >
                <option value="BLOCKS">BLOCKS</option>
                <option value="DUPLICATES">DUPLICATES</option>
                <option value="RELATES_TO">RELATES_TO</option>
              </select>

              <select
                value={linkTargetId}
                onChange={(e) => setLinkTargetId(e.target.value)}
                required
              >
                <option value="">Select target issue...</option>
                {incidents
                  .filter((item) => item.id !== incident.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {(item.issue_key || `#${item.id}`) + " — " + item.title}
                    </option>
                  ))}
              </select>

              <button type="submit" disabled={savingLink || !linkTargetId}>
                {savingLink ? "Linking..." : "Link Issue"}
              </button>
            </form>

            {linkError && (
              <p style={{ color: "#fca5a5", fontSize: 13, margin: "4px 0 8px" }}>
                {linkError}
              </p>
            )}

            {linksData.outgoing.length === 0 && linksData.incoming.length === 0 ? (
              <p style={{ fontSize: 13, opacity: 0.75, margin: 0 }}>
                No linked issues yet.
              </p>
            ) : (
              <ul style={{ paddingLeft: 18, margin: 0 }}>
                {linksData.outgoing.map((lnk) => (
                  <li key={lnk.id} style={{ fontSize: 13, marginBottom: 6 }}>
                    <strong>{lnk.relation}</strong> →{" "}
                    {lnk.target_key || `#${lnk.target}`} {lnk.target_title}
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ marginLeft: 8, padding: "2px 6px" }}
                      onClick={() => handleDeleteLink(lnk.id)}
                    >
                      Unlink
                    </button>
                  </li>
                ))}
                {linksData.incoming.map((lnk) => (
                  <li key={`in-${lnk.id}`} style={{ fontSize: 13, marginBottom: 6 }}>
                    {lnk.source_key || `#${lnk.source}`}{" "}
                    <strong>{lnk.relation}</strong> this
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}