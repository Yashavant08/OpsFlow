const ENV_API_BASE =
  typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE
    ? String(import.meta.env.VITE_API_BASE).replace(/\/+$/, "")
    : "";

export const API_BASE = ENV_API_BASE || "http://localhost:8000/api";

export function getCookie(name) {
  if (typeof document === "undefined") return "";
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(";").shift() || "";
  return "";
}

export function extractApiError(data, fallback = "Something went wrong.") {
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (typeof data.detail === "string") return data.detail;
  if (Array.isArray(data.non_field_errors) && data.non_field_errors.length) {
    return data.non_field_errors.join(", ");
  }
  if (typeof data === "object") {
    const parts = Object.entries(data).map(
      ([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`
    );
    if (parts.length > 0) return parts.join(" | ");
  }
  return fallback;
}

export function buildHeaders(csrfToken = "", isJson = true) {
  const token = csrfToken || getCookie("csrftoken") || "";
  const headers = {};
  if (isJson) headers["Content-Type"] = "application/json";
  if (token) headers["X-CSRFToken"] = token;
  return headers;
}

export async function apiFetch(
  path,
  options = {},
  csrfToken = "",
  { timeoutMs = 15000 } = {}
) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const shouldSetJson = options.body !== undefined && !isFormData;

  const controller =
    !options.signal && typeof AbortController !== "undefined"
      ? new AbortController()
      : null;

  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const res = await fetch(`${API_BASE}${normalizedPath}`, {
      credentials: "include",
      ...options,
      signal: options.signal || controller?.signal,
      headers: {
        ...buildHeaders(csrfToken, shouldSetJson),
        ...(options.headers || {}),
      },
    });

    const contentType = res.headers.get("content-type") || "";
    let data = null;

    if (res.status !== 204) {
      if (contentType.includes("application/json")) {
        data = await res.json().catch(() => null);
      } else {
        const text = await res.text().catch(() => "");
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          if (res.status >= 500 && contentType.toLowerCase().includes("text/html")) {
            data = { detail: `Server error (${res.status}). Check Django console.` };
          } else {
            data = text ? { detail: text } : null;
          }
        }
      }
    }

    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    if (err?.name === "AbortError") {
      return {
        ok: false,
        status: 408,
        data: { detail: "Request timed out. Please try again." },
      };
    }
    return {
      ok: false,
      status: 0,
      data: { detail: "Network error. Check backend connection." },
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function apiFetchBlob(
  path,
  options = {},
  csrfToken = "",
  { timeoutMs = 15000 } = {}
) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const controller =
    !options.signal && typeof AbortController !== "undefined"
      ? new AbortController()
      : null;

  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const res = await fetch(`${API_BASE}${normalizedPath}`, {
      credentials: "include",
      ...options,
      signal: options.signal || controller?.signal,
      headers: {
        ...buildHeaders(csrfToken, false),
        ...(options.headers || {}),
      },
    });

    const contentType = res.headers.get("content-type") || "";
    const disposition = res.headers.get("content-disposition") || "";

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const friendlyError =
        res.status >= 500 && contentType.toLowerCase().includes("text/html")
          ? `Server error (${res.status}). Check Django console.`
          : text;
      return {
        ok: false,
        status: res.status,
        contentType,
        disposition,
        blob: null,
        errorText: friendlyError,
      };
    }

    const blob = await res.blob();
    return {
      ok: true,
      status: res.status,
      contentType,
      disposition,
      blob,
      errorText: "",
    };
  } catch (err) {
    return {
      ok: false,
      status: err?.name === "AbortError" ? 408 : 0,
      contentType: "",
      disposition: "",
      blob: null,
      errorText:
        err?.name === "AbortError"
          ? "Request timed out."
          : "Network error. Check backend connection.",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}