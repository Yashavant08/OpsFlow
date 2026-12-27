import { useState } from "react";
import { getSlaStatus } from "../utils/sla";

const COLUMNS = [
  { key: "OPEN", label: "Open" },
  { key: "IN_PROGRESS", label: "In Progress" },
  { key: "ESCALATED", label: "Escalated" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "CLOSED", label: "Closed" },
];

export default function KanbanBoard({
  incidents,
  loading,
  updatingId,
  canChangeStatus = false,
  canClose = false,
  onPatch,
  onSelect,
}) {
  const [draggingId, setDraggingId] = useState(null);
  const [dragOverCol, setDragOverCol] = useState(null);

  if (loading) return <p style={{ color: "#3e6163" }}>Loading board...</p>;

  function handleDragStart(e, item) {
    if (!canChangeStatus || updatingId === item.id) {
      e.preventDefault();
      return;
    }
    setDraggingId(item.id);
    e.dataTransfer.setData("text/plain", String(item.id));
    e.dataTransfer.effectAllowed = "move";
  }

  function handleDragOver(e, colKey) {
    if (!canChangeStatus) return;
    if (colKey === "CLOSED" && !canClose) return;
    e.preventDefault();
    setDragOverCol(colKey);
  }

  function handleDragLeave() {
    setDragOverCol(null);
  }

  function handleDrop(e, targetStatus) {
    e.preventDefault();
    setDragOverCol(null);

    const id = Number(e.dataTransfer.getData("text/plain") || draggingId);
    setDraggingId(null);

    if (!id) return;
    const item = incidents.find((i) => i.id === id);
    if (!item || item.status === targetStatus) return;
    if (targetStatus === "CLOSED" && !canClose) return;

    onPatch(id, { status: targetStatus });
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(5, minmax(220px, 1fr))",
        gap: 12,
        overflowX: "auto",
        paddingBottom: 8,
      }}
    >
      {COLUMNS.map((col) => {
        const colItems = incidents.filter((i) => i.status === col.key);
        const isDropTarget = dragOverCol === col.key;
        const isLocked = col.key === "CLOSED" && !canClose;

        return (
          <div
            key={col.key}
            onDragOver={(e) => handleDragOver(e, col.key)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, col.key)}
            style={{
              background: isDropTarget ? "#e7f3ec" : "#f7fbf8",
              border: isDropTarget
                ? "1px dashed #3a7d7c"
                : "1px solid #d5e4dc",
              borderRadius: 12,
              padding: 12,
              minHeight: 320,
              opacity: isLocked ? 0.78 : 1,
              boxShadow: "0 1px 2px rgba(31, 92, 99, 0.04)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
                paddingBottom: 8,
                borderBottom: "1px solid #d5e4dc",
                fontWeight: 700,
                fontSize: 13,
                color: "#1d3b3e",
              }}
            >
              <span>
                {col.label} {isLocked ? "🔒" : ""}
              </span>
              <span
                style={{
                  background: "#e7f3ec",
                  color: "#1f5c63",
                  border: "1px solid #bfe0cf",
                  padding: "2px 8px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {colItems.length}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {colItems.length === 0 ? (
                <div
                  style={{
                    fontSize: 12,
                    color: "#688585",
                    textAlign: "center",
                    padding: "18px 8px",
                    border: "1px dashed #d5e4dc",
                    borderRadius: 8,
                    background: "#ffffff",
                  }}
                >
                  Drop here
                </div>
              ) : (
                colItems.map((item) => {
                  const sla = getSlaStatus(item);
                  const assigneeName =
                    typeof item.assignee === "object"
                      ? item.assignee?.username
                      : item.assignee_username || "";
                  const busy = updatingId === item.id;

                  return (
                    <div
                      key={item.id}
                      draggable={canChangeStatus && !busy}
                      onDragStart={(e) => handleDragStart(e, item)}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverCol(null);
                      }}
                      onClick={() => onSelect(item)}
                      style={{
                        background: "#ffffff",
                        border: "1px solid #d5e4dc",
                        borderRadius: 10,
                        padding: 11,
                        color: "#1d3b3e",
                        cursor: canChangeStatus ? "grab" : "pointer",
                        opacity: busy || draggingId === item.id ? 0.55 : 1,
                        boxShadow: "0 1px 2px rgba(31, 92, 99, 0.04)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 11,
                          color: "#688585",
                          fontWeight: 600,
                          marginBottom: 4,
                        }}
                      >
                        <span>#{item.id}</span>
                        <span style={{ color: "#1f5c63", fontWeight: 700 }}>
                          {item.severity}
                        </span>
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
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: 999,
                            fontWeight: 700,
                            background: sla.isAlert ? "#fbf2ee" : "#eaf6f0",
                            color: sla.isAlert ? "#8f4d3d" : "#2b6752",
                            border: sla.isAlert
                              ? "1px solid #ead0c6"
                              : "1px solid #bfe2d2",
                          }}
                        >
                          {sla.label}
                        </span>
                        <span style={{ color: "#3e6163", fontWeight: 600 }}>
                          {assigneeName || "Unassigned"}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}