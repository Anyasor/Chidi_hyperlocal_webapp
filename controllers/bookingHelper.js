/**
 * LocalPros · controllers/bookingHelper.js
 * Shared formatting helpers.
 */

export function formatSchedule(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "To be scheduled";
  const time = date.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
  const isToday = date.toDateString() === new Date().toDateString();
  if (isToday) return `Today, ${time}`;
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day}, ${time}`;
}

export function timeAgo(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "recently";
  const mins = Math.max(1, Math.round((Date.now() - date.getTime()) / 60000));
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Compact relative timestamp for inbox/conversation lists:
 *   "now" · "12m" · "5h" · "Yesterday" · "Mon" · "17 Oct"
 */
export function inboxTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const mins = Math.round((now.getTime() - date.getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24 && date.toDateString() === now.toDateString()) return `${hours}h`;
  const yesterday = new Date(now.getTime() - 86400000);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  const days = Math.round(hours / 24);
  if (days < 7) return date.toLocaleDateString("en-GB", { weekday: "short" });
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function areaFromAddress(address, fallback = "Nearby") {
  const parts = String(address || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return parts[0] || fallback;
}

export function cityFromAddress(address, fallback = "Abuja") {
  const parts = String(address || "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || fallback;
}
