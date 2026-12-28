const DIFF_FIELDS = [
  "title",
  "description",
  "issue_type",
  "priority",
  "category",
  "severity",
  "status",
  "environment",
  "steps_to_reproduce",
  "expected_behavior",
  "actual_behavior",
  "request_type",
  "approval_status",
];

function computeChangedFields(draftPayload, latest) {
  if (!draftPayload || !latest) return [];
  return DIFF_FIELDS.filter((field) => {
    if (!(field in draftPayload)) return false;
    const draftVal = String(draftPayload[field] ?? "").trim();
    const latestVal = String(latest[field] ?? "").trim();
    return draftVal !== latestVal;
  });
}

export default function ConflictModal({
  conflict,
  updating = false,
  onKeepEditing,
  onReloadLatest,
  onRetryOnLatestVersion,
}) {
  if (!conflict) return null;

  const detail =
    conflict.detail ||
    "Another teammate updated this item while you were editing.";
  const currentVersion = conflict.current_version ?? conflict.currentVersion;
  const latest = conflict.latest || null;
  const latestVersion = latest?.version ?? currentVersion;
  const targetId = latest?.id ?? conflict.incidentId ?? conflict.id;
  const changedFields = computeChangedFields(conflict.draftPayload, latest);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      onClick={() => {
        if (!updating) onKeepEditing?.();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        background: "rgba(2, 6, 23, 0.72)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 560,
          borderRadius: 12,
          padding: 20,
          background: "#0f172a",
          border: "1px solid rgba(245, 158, 11, 0.55)",
          color: "#f8fafc",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
        }}
      >
        <h3 id="conflict-modal-title" style={{ margin: 0, color: "#fbbf24" }}>
          409 Conflict Detected
          {currentVersion != null ? ` (Stale v${currentVersion})` : ""}
        </h3>

        <p
          style={{
            marginTop: 8,
            marginBottom: 12,
            fontSize: 14,
            color: "#cbd5e1",
          }}
        >
          {detail}
        </p>

        {latest && (
          <div
            style={{
              padding: 12,
              borderRadius: 8,
              background: "#020617",
              border: "1px solid rgba(148, 163, 184, 0.2)",
              fontSize: 13,
              display: "grid",
              gap: 6,
            }}
          >
            <div>
              <strong>Latest Title:</strong> {latest.title}
            </div>
            <div>
              <strong>Latest Status:</strong> {latest.status} |{" "}
              <strong>Severity:</strong> {latest.severity}
            </div>
            {latestVersion != null && (
              <div>
                <strong>Server Version:</strong> v{latestVersion}
              </div>
            )}

            {changedFields.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <strong style={{ color: "#fcd34d" }}>
                  Fields differing from your draft:
                </strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {changedFields.map((field) => (
                    <li key={field}>
                      <code>{field}</code> — yours:{" "}
                      <em>{String(conflict.draftPayload[field] ?? "")}</em> →
                      server: <strong>{String(latest[field] ?? "")}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div
          style={{
            marginTop: 16,
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="btn-secondary"
            disabled={updating}
            onClick={onKeepEditing}
          >
            Keep Editing
          </button>

          <button
            type="button"
            className="btn-secondary"
            disabled={updating || !latest}
            onClick={() => onReloadLatest?.(latest)}
          >
            Reload Latest
          </button>

          {targetId != null && latestVersion != null && conflict.draftPayload && (
            <button
              type="button"
              disabled={updating}
              onClick={() =>
                onRetryOnLatestVersion?.(targetId, {
                  ...conflict.draftPayload,
                  version: latestVersion,
                })
              }
            >
              {updating ? "Retrying..." : `Retry on v${latestVersion}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}