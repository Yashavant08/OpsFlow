import { useState } from "react";

export default function NotificationBell({
  notifications = [],
  onMarkAllRead,
  onClear,
}) {
  const [open, setOpen] = useState(false);

  const normalized = notifications.map((n) => {
    const kind = String(n.kind || n.type || "MESSAGE").toUpperCase();
    const isUnread = !(n.read ?? n.is_read ?? false);
    const isAlert =
      Boolean(n.isAlert) ||
      (isUnread && (kind === "MENTION" || kind === "MESSAGE"));
    return { ...n, kind, isUnread, isAlert };
  });

  const unreadCount = normalized.filter((n) => n.isUnread).length;
  const hasRedAlert = normalized.some((n) => n.isAlert);

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen && unreadCount > 0) onMarkAllRead?.();
        }}
        title="Notifications"
        className={`notif-bell ${hasRedAlert ? "has-alert" : ""}`}
        style={{
          position: "relative",
          width: 38,
          height: 38,
          borderRadius: 10,
          border: hasRedAlert
            ? "1.5px solid #dc2626"
            : "1px solid var(--border-strong)",
          background: hasRedAlert ? "#fef2f2" : "var(--bg-subtle)",
          color: "var(--text-primary)",
          cursor: "pointer",
          fontSize: 16,
          padding: 0,
        }}
      >
        🔔
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: -5,
              right: -5,
              minWidth: 18,
              height: 18,
              padding: "0 4px",
              borderRadius: 999,
              background: hasRedAlert ? "#dc2626" : "var(--accent)",
              color: "#ffffff",
              fontSize: 10,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: 44,
            width: 310,
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            borderRadius: 12,
            boxShadow: "var(--shadow-md)",
            padding: 10,
            zIndex: 50,
            color: "var(--text-primary)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
            }}
          >
            <strong style={{ fontSize: 13 }}>Notifications</strong>
            <button
              type="button"
              onClick={onClear}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--text-muted)",
                fontSize: 11,
                cursor: "pointer",
                padding: 2,
              }}
            >
              Clear all
            </button>
          </div>

          {normalized.length === 0 ? (
            <div
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                padding: "12px 0",
                textAlign: "center",
              }}
            >
              All caught up.
            </div>
          ) : (
            <div
              style={{
                maxHeight: 280,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              {normalized.slice(0, 15).map((n) => (
                <div
                  key={n.id}
                  className={`notification-item ${n.isAlert ? "is-alert" : ""}`}
                  data-kind={n.kind}
                  style={{
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: n.isAlert ? "#fef2f2" : "var(--bg-subtle)",
                    border: "1px solid var(--border)",
                    borderLeft: n.isAlert
                      ? "4px solid #dc2626"
                      : "1px solid var(--border)",
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{n.title}</div>
                  {n.detail && (
                    <div style={{ color: "var(--text-secondary)", marginTop: 2 }}>
                      {n.detail}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}