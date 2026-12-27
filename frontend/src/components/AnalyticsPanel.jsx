import { useEffect, useState } from "react";
import { apiFetch, apiFetchBlob } from "../api/client.js";

function parseFilename(headerValue, fallback) {
  if (!headerValue) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(headerValue);
  return match?.[1] || fallback;
}

export default function AnalyticsPanel({ workspaceSlug }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  async function loadAnalytics() {
    setLoading(true);
    try {
      const q = workspaceSlug ? `?workspace=${encodeURIComponent(workspaceSlug)}` : "";
      const { ok, data: res } = await apiFetch(`/incidents/analytics/${q}`);
      if (ok && res) setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
  }, [workspaceSlug]);

  async function handleExportCsv() {
    setExportError("");
    setExporting(true);
    try {
      const q = workspaceSlug ? `?workspace=${encodeURIComponent(workspaceSlug)}` : "";
      const { ok, status, contentType, disposition, blob, errorText } =
        await apiFetchBlob(`/incidents/export-csv/${q}`);

      if (!ok || !blob) {
        setExportError(errorText || `CSV export failed (${status}).`);
        return;
      }

      if (contentType.toLowerCase().includes("text/html")) {
        setExportError(
          "Received HTML instead of CSV (check auth redirect or API route)."
        );
        return;
      }

      const fallbackName = workspaceSlug
        ? `opsflow_incidents_${workspaceSlug}.csv`
        : "opsflow_incidents.csv";
      const fileName = parseFilename(disposition, fallbackName);

      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch {
      setExportError("Network error while downloading CSV.");
    } finally {
      setExporting(false);
    }
  }

  if (loading && !data) return <p>Loading analytics...</p>;
  if (!data) return <p>No analytics data available.</p>;

  const renderBarList = (title, items, labelKey) => (
    <div
      style={{
        padding: 16,
        borderRadius: 10,
        background: "rgba(15, 23, 42, 0.55)",
        border: "1px solid rgba(148, 163, 184, 0.2)",
      }}
    >
      <h4 style={{ marginTop: 0, marginBottom: 12 }}>{title}</h4>
      {items.length === 0 ? (
        <p style={{ opacity: 0.7, fontSize: 13 }}>No data</p>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {items.map((row) => {
            const pct = data.total > 0 ? Math.round((row.count / data.total) * 100) : 0;
            return (
              <div key={row[labelKey]} style={{ fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span>{row[labelKey] || "UNKNOWN"}</span>
                  <strong>
                    {row.count} ({pct}%)
                  </strong>
                </div>
                <div
                  style={{
                    height: 8,
                    borderRadius: 4,
                    background: "rgba(148, 163, 184, 0.18)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      background: "#38bdf8",
                      borderRadius: 4,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <section className="panel" style={{ display: "grid", gap: 18 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <h3 style={{ margin: 0 }}>SLA &amp; Operations Analytics</h3>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={loadAnalytics}
            disabled={loading}
          >
            Refresh
          </button>
          <button type="button" onClick={handleExportCsv} disabled={exporting}>
            {exporting ? "Exporting..." : "Export CSV"}
          </button>
        </div>
      </div>

      {exportError && (
        <p style={{ color: "#f87171", margin: 0, fontSize: 13 }}>{exportError}</p>
      )}

      <div className="stats-grid" style={{ marginBottom: 0 }}>
        <div className="stat-card">
          <span className="stat-label">SLA Compliance</span>
          <span className="stat-value">{data.sla_compliance_pct}%</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">MTTR (Avg Resolution)</span>
          <span className="stat-value">{data.mttr_hours}h</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Resolved / Total</span>
          <span className="stat-value">
            {data.resolved} / {data.total}
          </span>
        </div>
        <div className="stat-card danger">
          <span className="stat-label">SLA Breached</span>
          <span className="stat-value">{data.breached}</span>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 14,
        }}
      >
        {renderBarList("By Status", data.by_status, "status")}
        {renderBarList("By Severity", data.by_severity, "severity")}
        {renderBarList("By Issue Type", data.by_type, "issue_type")}
      </div>
    </section>
  );
}