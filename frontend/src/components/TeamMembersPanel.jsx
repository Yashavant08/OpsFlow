import { useEffect, useState } from "react";
import { apiFetch, extractApiError } from "../api/client.js";

export default function TeamMembersPanel({
  workspaceSlug,
  workspaceName,
  csrfToken,
  currentUsername,
  isAdmin,
  onMembersChanged,
}) {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [newUsername, setNewUsername] = useState("");
  const [newRole, setNewRole] = useState("RESPONDER");
  const [submitting, setSubmitting] = useState(false);

  async function fetchMembers() {
    if (!workspaceSlug) return;
    setLoading(true);
    setError("");
    try {
      const { ok, data } = await apiFetch(
        `/workspaces/${encodeURIComponent(workspaceSlug)}/members/`
      );
      if (ok && Array.isArray(data)) {
        setMembers(data);
      } else {
        setMembers([]);
        setError(extractApiError(data, "Failed to load members."));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchMembers();
  }, [workspaceSlug]);

  async function handleAddMember(e) {
    e.preventDefault();
    if (!newUsername.trim()) return;
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      const { ok, data } = await apiFetch(
        `/workspaces/${encodeURIComponent(workspaceSlug)}/members/`,
        {
          method: "POST",
          body: JSON.stringify({
            username: newUsername.trim(),
            role: newRole,
          }),
        },
        csrfToken
      );

      if (ok) {
        setNewUsername("");
        setSuccess(`Added/updated ${data.username} as ${data.role}.`);
        await fetchMembers();
        onMembersChanged?.();
      } else {
        setError(extractApiError(data, "Failed to add member."));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(memberId, role) {
    setError("");
    setSuccess("");
    const { ok, data } = await apiFetch(
      `/workspaces/${encodeURIComponent(workspaceSlug)}/members/${memberId}/`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      },
      csrfToken
    );

    if (ok) {
      setMembers((prev) => prev.map((m) => (m.id === memberId ? data : m)));
      setSuccess(`Updated ${data.username} to ${data.role}.`);
      onMembersChanged?.();
    } else {
      setError(extractApiError(data, "Failed to update role."));
    }
  }

  async function handleRemove(member) {
    if (!window.confirm(`Remove ${member.username} from ${workspaceName}?`)) return;
    setError("");
    setSuccess("");
    const { ok, data } = await apiFetch(
      `/workspaces/${encodeURIComponent(workspaceSlug)}/members/${member.id}/`,
      { method: "DELETE" },
      csrfToken
    );

    if (ok) {
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      setSuccess(`Removed ${member.username}.`);
      onMembersChanged?.();
    } else {
      setError(extractApiError(data, "Failed to remove member."));
    }
  }

  return (
    <section className="panel">
      <h3>Team Members — {workspaceName || workspaceSlug}</h3>

      {isAdmin && (
        <form
          onSubmit={handleAddMember}
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 16,
          }}
        >
          <input
            type="text"
            placeholder="Existing username (e.g. responder1)"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            style={{ minWidth: 220 }}
            required
          />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
            <option value="RESPONDER">RESPONDER</option>
            <option value="REPORTER">REPORTER</option>
            <option value="ADMIN">ADMIN</option>
          </select>
          <button type="submit" disabled={submitting}>
            {submitting ? "Adding..." : "+ Add Member"}
          </button>
        </form>
      )}

      {error && <p style={{ color: "#fca5a5", marginTop: 0 }}>{error}</p>}
      {success && <p style={{ color: "#86efac", marginTop: 0 }}>{success}</p>}

      {loading ? (
        <p style={{ color: "#94a3b8" }}>Loading members...</p>
      ) : members.length === 0 ? (
        <p style={{ color: "#94a3b8" }}>No members found in this workspace.</p>
      ) : (
        <div className="table-wrap">
          <table className="incidents-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Email</th>
                <th>Role</th>
                {isAdmin && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.username}</strong>
                    {m.username === currentUsername ? " (You)" : ""}
                  </td>
                  <td>{m.email || "—"}</td>
                  <td>
                    {isAdmin ? (
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.id, e.target.value)}
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="RESPONDER">RESPONDER</option>
                        <option value="REPORTER">REPORTER</option>
                      </select>
                    ) : (
                      <span className="badge badge-ok">{m.role}</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td>
                      <button
                        type="button"
                        className="btn-danger"
                        disabled={m.username === currentUsername}
                        onClick={() => handleRemove(m)}
                      >
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}