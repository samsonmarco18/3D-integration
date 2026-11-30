export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

/** server timestamps are UTC "YYYY-MM-DD HH:MM:SS" */
export const parseUTC = (s) => (s ? Date.parse(s.replace(" ", "T") + "Z") : 0);

export function timeAgo(s) {
  if (!s) return "—";
  const diff = Date.now() - parseUTC(s);
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(parseUTC(s)).toLocaleDateString();
}

export function formatDate(s) {
  if (!s) return "—";
  return new Date(parseUTC(s)).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function toast(message, tone = "info") {
  window.dispatchEvent(new CustomEvent("meridian:toast", { detail: { message, tone } }));
}
