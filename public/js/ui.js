// ============================================================
// Reusable UI & Accessibility Helpers
// ============================================================

const copyTimers = new WeakMap();
let lastAnnouncement = "";

/**
 * Copy plain text to the clipboard with legacy fallback for restricted contexts.
 */
export async function copyText(text) {
  if (!text) throw new Error("Nothing to copy");

  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fallback for browsers or origins that deny navigator.clipboard
    const previousFocus = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;";
    document.body.appendChild(field);
    field.select();
    try {
      const ok = document.execCommand("copy");
      if (!ok) throw new Error("Copy failed");
    } finally {
      field.remove();
      previousFocus?.focus?.({ preventScroll: true });
    }
  }
}

/**
 * Show visual and screen-reader feedback on a copy button using a sibling role="status" span.
 */
export function reportCopyFeedback(button, ok, successText = "Copied") {
  const tip = button.nextElementSibling;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");

  let message = ok ? successText : "Copy failed";
  if (message === lastAnnouncement) {
    message += "\u00A0"; // Ensures screen readers repeat identical announcements
  }
  lastAnnouncement = message;

  if (tip && tip.getAttribute("role") === "status") {
    tip.textContent = "";
    requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }

  button.setAttribute(ok ? "data-copied" : "data-failed", "");

  const label = button.querySelector(".copy-label");
  if (label) {
    if (!button.dataset.defaultLabel) {
      button.dataset.defaultLabel = label.textContent || "";
    }
    label.textContent = ok ? "Copied" : "Failed";
  }

  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (tip && tip.getAttribute("role") === "status") {
        tip.textContent = "";
      }
      if (label && button.dataset.defaultLabel) {
        label.textContent = button.dataset.defaultLabel;
      }
    }, 1800)
  );
}

/**
 * Format duration in milliseconds to a readable label (e.g., "1.4 s" or "420 ms").
 */
export function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Format file sizes in bytes to KB / MB.
 */
export function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Format ISO timestamp into a short relative or date string.
 */
export function formatRelativeDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
