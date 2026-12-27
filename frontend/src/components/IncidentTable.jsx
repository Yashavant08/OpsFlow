import { formatSlaBadge } from "../utils/sla";

export default function IncidentTable({
  incidents,
  loading,
  usersList,
  updatingId,
  canAssign = false,
  canClose = false,
  canEscalate = false,
  canResolve = false,
  canChangeStatus = false,
  onPatch,
  onSelect,
}) {
  if (loading) return <p>Loading incidents...</p>;
  if (incidents.length === 0) return <p>No incidents found.</p>;

  return (
    <div className="table-wrap">
      <table className="incidents-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Title</th>
            <th>Severity</th>
            <th>Status</th>
            <th>SLA Due</th>
            <th>SLA Status</th>
            {canAssign && usersList.length > 0 && <th>Assignee</th>}
            <th>Quick Actions</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {incidents.map((item) => {
            const rawAssignee =
              typeof item.assignee === "object"
                ? item.assignee?.id
                : item.assignee;
            const currentAssigneeId =
              rawAssignee !== null && rawAssignee !== undefined
                ? String(rawAssignee)
                : "";
            const busy = updatingId === item.id;
            const isTerminal =
              item.status === "RESOLVED" || item.status === "CLOSED";

            return (
              <tr key={item.id}>
                <td>#{item.id}</td>
                <td>
                  <strong>{item.title}</strong>
                  <div className="cell-subtext">{item.description}</div>
                </td>
                <td>{item.severity}</td>
                <td>{item.status}</td>
                <td>
                  {item.sla_due_at
                    ? new Date(item.sla_due_at).toLocaleString()
                    : "-"}
                </td>
                <td>
                  <span
                    className={`badge ${
                      item.is_sla_breached ? "badge-breached" : "badge-ok"
                    }`}
                  >
                    {item.is_sla_breached ? "YES" : "NO"}
                  </span>
                  <div className="cell-subtext">{formatSlaBadge(item)}</div>
                </td>
                {canAssign && usersList.length > 0 && (
                  <td>
                    <select
                      disabled={busy}
                      value={currentAssigneeId}
                      onChange={(e) =>
                        onPatch(item.id, {
                          assignee_id: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {usersList.map((u) => (
                        <option key={u.id} value={String(u.id)}>
                          {u.username}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                <td>
                  <div
                    className="actions-row"
                    style={{
                      display: "flex",
                      gap: 6,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    {canChangeStatus ? (
                      <select
                        disabled={busy}
                        value={item.status}
                        onChange={(e) =>
                          onPatch(item.id, { status: e.target.value })
                        }
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="ESCALATED">ESCALATED</option>
                        <option value="RESOLVED">RESOLVED</option>
                        {canClose && <option value="CLOSED">CLOSED</option>}
                      </select>
                    ) : (
                      <span>{item.status}</span>
                    )}

                    {canEscalate &&
                      item.status !== "ESCALATED" &&
                      !isTerminal && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onPatch(item.id, { status: "ESCALATED" })
                          }
                        >
                          Escalate
                        </button>
                      )}

                    {canResolve && !isTerminal && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          onPatch(item.id, { status: "RESOLVED" })
                        }
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onSelect(item)}
                  >
                    View
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}