export function getSlaStatus(incident) {
  if (!incident) {
    return { label: "No SLA", isAlert: false };
  }
  if (incident.status === "RESOLVED" || incident.status === "CLOSED") {
    return { label: "Completed", isAlert: false };
  }
  if (incident.is_sla_breached) {
    return { label: "SLA Breached", isAlert: true };
  }
  if (!incident.sla_due_at) {
    return { label: "No SLA", isAlert: false };
  }

  const diffMs = new Date(incident.sla_due_at).getTime() - Date.now();
  const diffMins = Math.round(diffMs / 60000);

  if (diffMins <= 0) {
    return { label: "Overdue", isAlert: true };
  }
  if (diffMins < 60) {
    return { label: `${diffMins}m left`, isAlert: diffMins <= 15 };
  }

  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return {
    label: mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`,
    isAlert: false,
  };
}

export function formatSlaBadge(incident) {
  return getSlaStatus(incident).label;
}

export default formatSlaBadge;