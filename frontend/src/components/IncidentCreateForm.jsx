export default function IncidentCreateForm({
  title,
  description,
  category,
  severity,
  creating,
  message,
  onTitleChange,
  onDescriptionChange,
  onCategoryChange,
  onSeverityChange,
  onSubmit,
}) {
  return (
    <form
      onSubmit={onSubmit}
      style={{
        padding: 16,
        border: "1px solid #ddd",
        borderRadius: 8,
        marginBottom: 24,
      }}
    >
      <h3 style={{ marginTop: 0 }}>Create New Incident</h3>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 10,
          marginBottom: 10,
        }}
      >
        <input
          type="text"
          placeholder="Title (e.g. Payment gateway timeout)"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          required
        />
        <input
          type="text"
          placeholder="Description"
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          required
        />
        <select
          value={category}
          onChange={(e) => onCategoryChange(e.target.value)}
        >
          <option value="NETWORK">Network / Internet</option>
          <option value="HARDWARE">Hardware / System</option>
          <option value="SOFTWARE">Software / Portal</option>
          <option value="FACILITY">Facility / General</option>
        </select>
        <select
          value={severity}
          onChange={(e) => onSeverityChange(e.target.value)}
        >
          <option value="P1">P1 - Critical (30m SLA)</option>
          <option value="P2">P2 - High (2h SLA)</option>
          <option value="P3">P3 - Medium (4h SLA)</option>
          <option value="P4">P4 - Low (24h SLA)</option>
        </select>
      </div>
      <button type="submit" disabled={creating}>
        {creating ? "Creating..." : "Create Incident"}
      </button>
      {message && <span style={{ marginLeft: 12 }}>{message}</span>}
    </form>
  );
}