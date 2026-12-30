// ============================================================
// Local Storage Persistence Helper
// Stores conversations, settings, and performance metrics locally.
// ============================================================

const STORAGE_KEYS = {
  CONVERSATIONS: "local_llama_conversations_v1",
  ACTIVE_ID: "local_llama_active_id_v1",
  SETTINGS: "local_llama_settings_v1",
  METRICS: "local_llama_metrics_v1",
};

export const DEFAULT_SETTINGS = {
  model: "", // Empty means use server default from /api/info
  temperature: 0.7,
  maxTokens: 1024,
  systemPrompt:
    "You are a helpful, concise local AI assistant. Use clear formatting and Markdown when helpful.",
  ragEnabled: false,
  topK: 4,
};

export const DEFAULT_METRICS = {
  lastDurationMs: null,
  lastTokensPerSec: null,
  lastEvalCount: null,
  lastModel: null,
};

function safeRead(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function createId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function loadConversations() {
  const list = safeRead(STORAGE_KEYS.CONVERSATIONS, []);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (c) =>
      c &&
      typeof c === "object" &&
      typeof c.id === "string" &&
      typeof c.title === "string" &&
      Array.isArray(c.messages)
  );
}

export function saveConversations(conversations) {
  return safeWrite(STORAGE_KEYS.CONVERSATIONS, conversations);
}

export function loadActiveId() {
  const id = safeRead(STORAGE_KEYS.ACTIVE_ID, null);
  return typeof id === "string" ? id : null;
}

export function saveActiveId(id) {
  return safeWrite(STORAGE_KEYS.ACTIVE_ID, id);
}

export function createConversation(title = "New chat") {
  const now = new Date().toISOString();
  return {
    id: createId("chat"),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function deriveTitleFromPrompt(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42).trim()}…` : cleaned;
}

export function loadSettings() {
  const stored = safeRead(STORAGE_KEYS.SETTINGS, {});
  return {
    ...DEFAULT_SETTINGS,
    ...(stored && typeof stored === "object" ? stored : {}),
  };
}

export function saveSettings(settings) {
  return safeWrite(STORAGE_KEYS.SETTINGS, {
    ...DEFAULT_SETTINGS,
    ...settings,
  });
}

export function loadMetrics() {
  const stored = safeRead(STORAGE_KEYS.METRICS, {});
  return {
    ...DEFAULT_METRICS,
    ...(stored && typeof stored === "object" ? stored : {}),
  };
}

export function saveMetrics(metrics) {
  return safeWrite(STORAGE_KEYS.METRICS, {
    ...DEFAULT_METRICS,
    ...metrics,
  });
}
