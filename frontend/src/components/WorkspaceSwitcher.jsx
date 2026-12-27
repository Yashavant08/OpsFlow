export default function WorkspaceSwitcher({
  workspaces,
  activeSlug,
  loadingWorkspaces,
  onChange,
  onLogout,
}) {
  return (
    <div className="header-actions">
      <select
        aria-label="Active Workspace"
        value={activeSlug || ""}
        disabled={loadingWorkspaces || workspaces.length === 0}
        onChange={(e) => onChange(e.target.value)}
      >
        {workspaces.length === 0 ? (
          <option value="">No workspace</option>
        ) : (
          workspaces.map((ws) => (
            <option key={ws.id} value={ws.slug}>
              {ws.name} ({ws.role})
            </option>
          ))
        )}
      </select>
      <button type="button" onClick={onLogout}>
        Logout
      </button>
    </div>
  );
}