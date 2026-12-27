import { getSlaStatus } from "../utils/sla";

function getDateKey(dateValue) {
  if (!dateValue) return "NO_SLA";
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "NO_SLA";
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function formatDayHeading(dateKey) {
  if (dateKey === "NO_SLA") return "No SLA Due Date";
  const d = new Date(`${dateKey}T00:00:00`);
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getCardStyle(item) {
  if (item.status === "RESOLVED" || item.status === "CLOSED") {
    return {
      borderLeft: "4px solid #3c8267",
      borderTop: "1px solid #bfe2d2",
      borderRight: "1px solid #bfe2d2",
      borderBottom: "1px solid #bfe2d2",
      background: "#eaf6f0",
    };
  }
  if (item.is_sla_breached) {
    return {
      borderLeft: "4px solid #a96a58",
      borderTop: "1px solid #ead0c6",
      borderRight: "1px solid #ead0c6",
      borderBottom: "1px solid #ead0c6",
      background: "#fbf2ee",
    };
  }
  if (item.status === "ESCALATED") {
    return {
      borderLeft: "4px solid #9c7a3c",
      borderTop: "1px solid #e7dab8",
      borderRight: "1px solid #e7dab8",
      borderBottom: "1px solid #e7dab8",
      background: "#faf6eb",
    };
  }
  return {
    borderLeft: "4px solid #3a7d7c",
    borderTop: "1px solid #bfe0cf",
    borderRight: "1px solid #bfe0cf",
    borderBottom: "1px solid #bfe0cf",
    background: "#e7f3ec",
  };
}

export default function SlaCalendar({ incidents, loading, onSelect }) {
  if (loading) return <p style={{ color: "#3e6163" }}>Loading SLA calendar...</p>;
  if (incidents.length === 0) {
    return <p style={{ color: "#688585" }}>No incidents to plot.</p>;
  }

  const grouped = incidents.reduce((acc, item) => {
    const key = getDateKey(item.sla_due_at);
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  const sortedKeys = Object.keys(grouped).sort((a, b) => {
    if (a === "NO_SLA") return 1;
    if (b === "NO_SLA") return -1;
    return a.localeCompare(b);
  });

  const todayKey = new Date().toISOString().slice(0, 10);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {sortedKeys.map((dateKey) => {
        const items = grouped[dateKey].sort(
          (a, b) =>
            new Date(a.sla_due_at || 0).getTime() -
            new Date(b.sla_due_at || 0).getTime()
        );
        const isToday = dateKey === todayKey;

        return (
          <div
            key={dateKey}
            className="sla-day-card"
            style={{
              background: "#ffffff",
              border: isToday ? "1px solid #3a7d7c" : "1px solid #d5e4dc",
              borderRadius: 12,
              padding: 14,
              boxShadow: "0 1px 2px rgba(31, 92, 99, 0.05)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
                paddingBottom: 8,
                borderBottom: "1px solid #e7f3ec",
                fontWeight: 700,
                fontSize: 13,
                color: "#1d3b3e",
              }}
            >
              <span>
                {formatDayHeading(dateKey)}{" "}
                {isToday && (
                  <span
                    style={{
                      marginLeft: 6,
                      fontSize: 11,
                      color: "#1f5c63",
                      background: "#e7f3ec",
                      border: "1px solid #bfe0cf",
                      padding: "1px 7px",
                      borderRadius: 999,
                      fontWeight: 700,
                    }}
                  >
                    TODAY
                  </span>
                )}
              </span>
              <span
                style={{
                  background: "#e7f3ec",
                  color: "#1f5c63",
                  border: "1px solid #bfe0cf",
                  padding: "2px 9px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {items.length}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                gap: 10,
              }}
            >
              {items.map((item) => {
                const sla = getSlaStatus(item);
                const timeStr = item.sla_due_at
                  ? new Date(item.sla_due_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "No deadline";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item)}
                    style={{
                      ...getCardStyle(item),
                      textAlign: "left",
                      borderRadius: 10,
                      padding: 12,
                      color: "#1d3b3e",
                      cursor: "pointer",
                      width: "100%",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 11,
                        color: "#3e6163",
                        fontWeight: 600,
                        marginBottom: 4,
                      }}
                    >
                      <span>
                        #{item.id} • {item.severity}
                      </span>
                      <span>{timeStr}</span>
                    </div>

                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 13.5,
                        color: "#1d3b3e",
                        marginBottom: 8,
                      }}
                    >
                      {item.title}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 11,
                      }}
                    >
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontWeight: 700,
                          background: "#ffffff",
                          color: sla.isAlert ? "#8f4d3d" : "#2b6752",
                          border: sla.isAlert
                            ? "1px solid #ead0c6"
                            : "1px solid #bfe2d2",
                        }}
                      >
                        {sla.label}
                      </span>
                      <span style={{ color: "#3e6163", fontWeight: 700 }}>
                        {item.status}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}