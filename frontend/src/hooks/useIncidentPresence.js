import { useEffect, useState } from "react";
import { apiFetch } from "../api/client.js";

export function useIncidentPresence(
  incidentId,
  isEditing = false,
  enabled = true,
  csrfToken = ""
) {
  const [viewers, setViewers] = useState([]);

  useEffect(() => {
    if (!enabled || !incidentId) {
      setViewers([]);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function sendHeartbeat() {
      try {
        const res = await apiFetch(
          `/incidents/${incidentId}/presence/`,
          {
            method: "POST",
            body: JSON.stringify({ mode: isEditing ? "editing" : "viewing" }),
            signal: controller.signal,
          },
          csrfToken
        );
        if (!cancelled && res.ok && Array.isArray(res.data?.viewers)) {
          setViewers(res.data.viewers);
        }
      } catch {
        // Ignore transient network/abort errors
      }
    }

    sendHeartbeat();
    const intervalId = setInterval(sendHeartbeat, 12000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      controller.abort();
    };
  }, [incidentId, isEditing, enabled, csrfToken]);

  return viewers;
}