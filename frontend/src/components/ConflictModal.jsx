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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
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
        style={{
          width: "100%",
          maxWidth: 520,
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

        <p style={{ marginTop: 8, marginBottom: 12, fontSize: 14, color: "#cbd5e1" }}>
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
              gap: 4,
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

          {latest && latestVersion != null && conflict.draftPayload && (
            <button
              type="button"
              disabled={updating}
              onClick={() =>
                onRetryOnLatestVersion?.(latest.id, {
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