// ============================================================
// Local Llama Chat — Main Frontend Controller (Stages 1–5)
// ============================================================

import {
  DEFAULT_SETTINGS,
  createConversation,
  deriveTitleFromPrompt,
  loadActiveId,
  loadConversations,
  loadMetrics,
  loadSettings,
  saveActiveId,
  saveConversations,
  saveMetrics,
  saveSettings,
} from "./js/storage.js";
import { handleCopyCodeClick, renderMarkdownInto } from "./js/markdown.js";
import {
  deleteDocument,
  fetchDocuments,
  fetchRagHealth,
  uploadPdfFiles,
} from "./js/rag.js";
import {
  copyText,
  formatBytes,
  formatDuration,
  formatRelativeDate,
  reportCopyFeedback,
} from "./js/ui.js";

const WELCOME_MESSAGE =
  "Hello! I'm your local AI assistant. How can I help you today?";

// DOM references — layout & sidebar
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebar-backdrop");
const sidebarOpenBtn = document.getElementById("sidebar-open-btn");
const sidebarCloseBtn = document.getElementById("sidebar-close-btn");

const newChatBtn = document.getElementById("new-chat-btn");
const historyList = document.getElementById("history-list");
const historyCount = document.getElementById("history-count");

const ollamaStatusDot = document.getElementById("ollama-status-dot");
const ollamaStatusText = document.getElementById("ollama-status-text");
const modelNameEl = document.getElementById("model-name");

// DOM references — header & chat
const activeChatSubtitle = document.getElementById("active-chat-subtitle");
const headerLastMetric = document.getElementById("header-last-metric");
const openDocsBtn = document.getElementById("open-docs-btn");
const headerDocCount = document.getElementById("header-doc-count");
const openDashboardBtn = document.getElementById("open-dashboard-btn");
const openSettingsBtn = document.getElementById("open-settings-btn");

const chatMessages = document.getElementById("chat-messages");
const srAnnouncer = document.getElementById("sr-announcer");

const ragToggleCheckbox = document.getElementById("rag-toggle-checkbox");
const ragStatusHint = document.getElementById("rag-status-hint");
const chatForm = document.getElementById("chat-form");
const messageInput = document.getElementById("message-input");
const sendBtn = document.getElementById("send-btn");
const stopBtn = document.getElementById("stop-btn");

// Dialogs — rename & delete
const renameDialog = document.getElementById("rename-dialog");
const renameInput = document.getElementById("rename-input");
const renameCancelBtn = document.getElementById("rename-cancel-btn");
const deleteDialog = document.getElementById("delete-dialog");
const deleteDialogBody = document.getElementById("delete-dialog-body");

// Dialog — PDF Documents
const docsDialog = document.getElementById("docs-dialog");
const docsCloseBtn = document.getElementById("docs-close-btn");
const ragHealthBanner = document.getElementById("rag-health-banner");
const pdfUploadForm = document.getElementById("pdf-upload-form");
const pdfFileInput = document.getElementById("pdf-file-input");
const chunkSizeInput = document.getElementById("chunk-size-input");
const chunkOverlapInput = document.getElementById("chunk-overlap-input");
const pdfUploadBtn = document.getElementById("pdf-upload-btn");
const pdfUploadStatus = document.getElementById("pdf-upload-status");
const docsSummaryCount = document.getElementById("docs-summary-count");
const indexedDocsList = document.getElementById("indexed-docs-list");

// Dialog — Settings
const settingsDialog = document.getElementById("settings-dialog");
const settingsForm = document.getElementById("settings-form");
const settingsCloseBtn = document.getElementById("settings-close-btn");
const settingsOllamaBanner = document.getElementById("settings-ollama-banner");
const settingsModelSelect = document.getElementById("settings-model-select");
const settingsModelWarning = document.getElementById("settings-model-warning");
const settingsTemp = document.getElementById("settings-temperature");
const settingsTempValue = document.getElementById("settings-temp-value");
const settingsMaxTokens = document.getElementById("settings-max-tokens");
const settingsTopK = document.getElementById("settings-top-k");
const settingsSystemPrompt = document.getElementById("settings-system-prompt");
const settingsResetBtn = document.getElementById("settings-reset-btn");

// Dialog — Performance Dashboard
const dashboardDialog = document.getElementById("dashboard-dialog");
const dashboardCloseBtn = document.getElementById("dashboard-close-btn");
const dashRefreshBtn = document.getElementById("dash-refresh-btn");
const dashModel = document.getElementById("dash-model");
const dashOllamaStatus = document.getElementById("dash-ollama-status");
const dashRagStatus = document.getElementById("dash-rag-status");
const dashDuration = document.getElementById("dash-duration");
const dashTps = document.getElementById("dash-tps");
const dashConversations = document.getElementById("dash-conversations");
const dashDocuments = document.getElementById("dash-documents");
const dashChunks = document.getElementById("dash-chunks");

// Application state
let conversations = loadConversations();
let activeConversationId = loadActiveId();
let settings = loadSettings();
let metrics = loadMetrics();
let serverDefaultModel = "llama3.2:1b";
let installedModels = [];
let ollamaConnected = false;
let ragState = {
  ragConnected: false,
  embeddingReady: false,
  embeddingModel: null,
  embeddingError: null,
  documents: 0,
  chunks: 0,
};
let indexedDocuments = [];
let selectedDocIds = new Set();

let isGenerating = false;
let activeAbortController = null;
let editingMessageIndex = null;
let dialogTargetChatId = null;

// ============================================================
// Core State Helpers
// ============================================================

function ensureActiveConversation() {
  if (conversations.length === 0) {
    const fresh = createConversation("New chat");
    conversations = [fresh];
    activeConversationId = fresh.id;
    persistState();
    return fresh;
  }

  let current = conversations.find((c) => c.id === activeConversationId);
  if (!current) {
    current = conversations[0];
    activeConversationId = current.id;
    saveActiveId(activeConversationId);
  }
  return current;
}

function getActiveConversation() {
  return ensureActiveConversation();
}

function getActiveModel() {
  return settings.model || serverDefaultModel;
}

function persistState() {
  saveConversations(conversations);
  saveActiveId(activeConversationId);
}

function announce(text) {
  srAnnouncer.textContent = "";
  window.setTimeout(() => {
    srAnnouncer.textContent = text;
  }, 50);
}

function scrollToBottom(force = false) {
  const distanceFromBottom =
    chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight;
  if (force || distanceFromBottom < 140) {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }
}

function setSidebarOpen(open) {
  sidebar.classList.toggle("open", open);
  sidebarBackdrop.hidden = !open;
}

function updateHeaderMetric() {
  if (typeof metrics.lastTokensPerSec === "number" && metrics.lastDurationMs) {
    headerLastMetric.textContent = `${metrics.lastTokensPerSec} tok/s · ${formatDuration(
      metrics.lastDurationMs
    )}`;
    headerLastMetric.hidden = false;
  } else if (typeof metrics.lastDurationMs === "number") {
    headerLastMetric.textContent = formatDuration(metrics.lastDurationMs);
    headerLastMetric.hidden = false;
  } else {
    headerLastMetric.hidden = true;
  }
}

function updateRagIndicators() {
  const docCount = Number(ragState.documents || 0);
  const chunkCount = Number(ragState.chunks || 0);
  headerDocCount.textContent = String(docCount);
  docsSummaryCount.textContent = `${docCount} doc${docCount === 1 ? "" : "s"} · ${chunkCount} chunk${
    chunkCount === 1 ? "" : "s"
  }`;

  ragToggleCheckbox.checked = Boolean(settings.ragEnabled);

  if (!ragState.ragConnected) {
    ragStatusHint.textContent = "RAG service offline";
  } else if (!ragState.embeddingReady) {
    ragStatusHint.textContent = "Embedding model required";
  } else if (docCount === 0) {
    ragStatusHint.textContent = "No PDFs indexed";
  } else if (selectedDocIds.size > 0) {
    ragStatusHint.textContent = `Filtering ${selectedDocIds.size} of ${docCount} PDF${
      docCount === 1 ? "" : "s"
    }`;
  } else {
    ragStatusHint.textContent = `Searching all ${docCount} PDF${docCount === 1 ? "" : "s"} (${chunkCount} chunks)`;
  }
}

function setGeneratingState(generating) {
  isGenerating = generating;
  sendBtn.disabled = generating;
  sendBtn.hidden = generating;
  sendBtn.setAttribute("aria-busy", String(generating));
  stopBtn.hidden = !generating;
}

// ============================================================
// Sidebar Rendering & Conversation Actions
// ============================================================

function renderHistory() {
  const current = getActiveConversation();
  historyCount.textContent = String(conversations.length);
  historyList.replaceChildren();

  conversations.forEach((conv) => {
    const li = document.createElement("li");
    li.className = `history-item${conv.id === current.id ? " active" : ""}`;

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "history-select-btn";
    selectBtn.setAttribute("aria-current", conv.id === current.id ? "true" : "false");

    const titleEl = document.createElement("span");
    titleEl.className = "history-title";
    titleEl.textContent = conv.title;

    const timeEl = document.createElement("span");
    timeEl.className = "history-time";
    timeEl.textContent = formatRelativeDate(conv.updatedAt);

    selectBtn.append(titleEl, timeEl);
    selectBtn.addEventListener("click", () => {
      if (conv.id !== activeConversationId) {
        switchConversation(conv.id);
      }
      setSidebarOpen(false);
    });

    const actions = document.createElement("div");
    actions.className = "history-item-actions";

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "icon-btn";
    renameBtn.setAttribute("aria-label", `Rename ${conv.title}`);
    renameBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9"/>
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>
      </svg>
    `;
    renameBtn.addEventListener("click", () => openRenameDialog(conv));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "icon-btn danger";
    deleteBtn.setAttribute("aria-label", `Delete ${conv.title}`);
    deleteBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 6h18"/>
        <path d="M8 6V4h8v2"/>
        <path d="M19 6l-1 14H6L5 6"/>
      </svg>
    `;
    deleteBtn.addEventListener("click", () => openDeleteDialog(conv));

    actions.append(renameBtn, deleteBtn);
    li.append(selectBtn, actions);
    historyList.appendChild(li);
  });

  activeChatSubtitle.textContent = current.title;
}

function stopGeneration() {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

function startNewChat() {
  stopGeneration();
  editingMessageIndex = null;

  const existing = getActiveConversation();
  if (existing.messages.length === 0) {
    messageInput.focus();
    setSidebarOpen(false);
    return;
  }

  const fresh = createConversation("New chat");
  conversations.unshift(fresh);
  activeConversationId = fresh.id;
  persistState();
  renderHistory();
  renderMessages();
  messageInput.value = "";
  messageInput.focus();
  setSidebarOpen(false);
}

function switchConversation(chatId) {
  stopGeneration();
  editingMessageIndex = null;
  activeConversationId = chatId;
  saveActiveId(activeConversationId);
  renderHistory();
  renderMessages();
  messageInput.focus();
}

function openRenameDialog(conv) {
  dialogTargetChatId = conv.id;
  renameInput.value = conv.title;
  renameDialog.showModal();
  renameInput.select();
}

function openDeleteDialog(conv) {
  dialogTargetChatId = conv.id;
  deleteDialogBody.textContent = `Delete "${conv.title}"? This removes it from your local browser storage.`;
  deleteDialog.showModal();
}

// ============================================================
// Message Rendering & Controls
// ============================================================

function createCopyButton(textToCopy, ariaLabel, labelText = "Copy") {
  const wrap = document.createElement("span");
  wrap.className = "copy";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "action-btn";
  btn.setAttribute("aria-label", ariaLabel);
  btn.innerHTML = `
    <svg class="icon-copy" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>
    <svg class="icon-check" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5"/>
    </svg>
    <span class="copy-label">${labelText}</span>
  `;

  btn.addEventListener("click", async () => {
    try {
      await copyText(textToCopy);
      reportCopyFeedback(btn, true);
    } catch {
      reportCopyFeedback(btn, false);
    }
  });

  const tip = document.createElement("span");
  tip.className = "copy-tip";
  tip.setAttribute("role", "status");

  wrap.append(btn, tip);
  return wrap;
}

function createCitationsElement(sources) {
  const box = document.createElement("div");
  box.className = "citations-box";

  const heading = document.createElement("p");
  heading.className = "citations-title";
  heading.textContent = "Sources";
  box.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "citations-list";

  sources.forEach((src, i) => {
    const item = document.createElement("li");
    item.className = "citation-item";

    const ref = document.createElement("span");
    ref.className = "citation-ref";
    ref.textContent = `[${i + 1}] ${src.filename} (p. ${src.page})`;

    const score = document.createElement("span");
    score.className = "citation-score";
    score.textContent =
      typeof src.score === "number" ? ` · relevance ${Math.round(src.score * 100)}%` : "";

    item.append(ref, score);
    list.appendChild(item);
  });

  box.appendChild(list);
  return box;
}

function createMessageRow(msg, index, isLatestAssistant) {
  const row = document.createElement("div");
  row.className = `message-row ${msg.role}${isLatestAssistant ? " latest" : ""}`;
  row.dataset.index = String(index);

  if (msg.role === "assistant" || msg.role === "error") {
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = msg.role === "error" ? "!" : "AI";
    row.appendChild(avatar);
  }

  const col = document.createElement("div");
  col.className = "message-content-col";

  if (msg.role === "user" && editingMessageIndex === index) {
    const editForm = document.createElement("form");
    editForm.className = "edit-form";

    const editLabel = document.createElement("label");
    editLabel.className = "visually-hidden";
    editLabel.htmlFor = `edit-msg-${index}`;
    editLabel.textContent = "Edit message";

    const textarea = document.createElement("textarea");
    textarea.id = `edit-msg-${index}`;
    textarea.className = "edit-textarea";
    textarea.value = msg.content;

    const actions = document.createElement("div");
    actions.className = "edit-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn-secondary";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => {
      editingMessageIndex = null;
      renderMessages();
    });

    const resendBtn = document.createElement("button");
    resendBtn.type = "submit";
    resendBtn.className = "btn-primary";
    resendBtn.textContent = "Save & Resend";

    actions.append(cancelBtn, resendBtn);
    editForm.append(editLabel, textarea, actions);

    editForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const updated = textarea.value.trim();
      if (!updated) return;
      editingMessageIndex = null;
      editAndResend(index, updated);
    });

    col.appendChild(editForm);
    row.appendChild(col);
    queueMicrotask(() => textarea.focus());
    return row;
  }

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  if (msg.role === "error") {
    bubble.setAttribute("role", "alert");
    const p = document.createElement("p");
    p.className = "message-text";
    p.textContent = msg.content;
    bubble.appendChild(p);
  } else if (msg.role === "assistant") {
    const body = document.createElement("div");
    body.className = "markdown-body";
    renderMarkdownInto(body, msg.content);
    bubble.appendChild(body);
    if (Array.isArray(msg.sources) && msg.sources.length > 0) {
      bubble.appendChild(createCitationsElement(msg.sources));
    }
  } else {
    const p = document.createElement("p");
    p.className = "message-text";
    p.textContent = msg.content;
    bubble.appendChild(p);
  }

  col.appendChild(bubble);

  if (msg.role === "assistant") {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.appendChild(createCopyButton(msg.content, "Copy response", "Copy"));

    if (isLatestAssistant) {
      const regenBtn = document.createElement("button");
      regenBtn.type = "button";
      regenBtn.className = "action-btn";
      regenBtn.disabled = isGenerating;
      regenBtn.setAttribute("aria-label", "Regenerate response");
      regenBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-3-6.7L21 8"/>
          <path d="M21 3v5h-5"/>
        </svg>
        <span>Regenerate</span>
      `;
      regenBtn.addEventListener("click", regenerateLastResponse);
      actions.appendChild(regenBtn);
    }

    if (msg.metrics && typeof msg.metrics.durationMs === "number" && msg.metrics.durationMs > 0) {
      const meta = document.createElement("span");
      meta.className = "msg-meta";
      const speed =
        typeof msg.metrics.tokensPerSec === "number"
          ? ` · ${msg.metrics.tokensPerSec} tok/s`
          : "";
      meta.textContent = `${formatDuration(msg.metrics.durationMs)}${speed}`;
      actions.appendChild(meta);
    }

    col.appendChild(actions);
  } else if (msg.role === "user") {
    const actions = document.createElement("div");
    actions.className = "message-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "action-btn";
    editBtn.disabled = isGenerating;
    editBtn.setAttribute("aria-label", "Edit and resend message");
    editBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9"/>
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>
      </svg>
      <span>Edit</span>
    `;
    editBtn.addEventListener("click", () => {
      editingMessageIndex = index;
      renderMessages();
    });

    actions.appendChild(editBtn);
    col.appendChild(actions);
  }

  row.appendChild(col);
  return row;
}

function renderWelcomeBubble() {
  const row = document.createElement("div");
  row.className = "message-row assistant";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = "AI";

  const col = document.createElement("div");
  col.className = "message-content-col";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  const p = document.createElement("p");
  p.className = "message-text";
  p.textContent = WELCOME_MESSAGE;

  bubble.appendChild(p);
  col.appendChild(bubble);
  row.append(avatar, col);
  return row;
}

function renderMessages() {
  const conv = getActiveConversation();
  chatMessages.replaceChildren();
  chatMessages.appendChild(renderWelcomeBubble());

  let latestAssistantIdx = -1;
  for (let i = conv.messages.length - 1; i >= 0; i -= 1) {
    if (conv.messages[i].role === "assistant") {
      latestAssistantIdx = i;
      break;
    }
  }

  conv.messages.forEach((msg, index) => {
    chatMessages.appendChild(createMessageRow(msg, index, index === latestAssistantIdx));
  });

  scrollToBottom(true);
}

function createStreamingRow() {
  const row = document.createElement("div");
  row.className = "message-row assistant latest";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = "AI";

  const col = document.createElement("div");
  col.className = "message-content-col";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  const body = document.createElement("div");
  body.className = "markdown-body";
  body.setAttribute("role", "progressbar");
  body.setAttribute("aria-label", "Generating response");

  const dots = document.createElement("div");
  dots.className = "typing-indicator";
  dots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i += 1) {
    const dot = document.createElement("span");
    dot.className = "typing-dot";
    dots.appendChild(dot);
  }
  body.appendChild(dots);

  bubble.appendChild(body);
  col.appendChild(bubble);
  row.append(avatar, col);
  chatMessages.appendChild(row);
  scrollToBottom(true);

  return { row, body };
}

// ============================================================
// Streaming Chat Request (with optional RAG)
// ============================================================

async function streamAssistantResponse(conv) {
  if (isGenerating) return;

  const model = getActiveModel();
  const payloadMessages = conv.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role, content: m.content }));

  setGeneratingState(true);
  const { row: streamRow, body: streamBody } = createStreamingRow();

  const controller = new AbortController();
  activeAbortController = controller;

  let accumulated = "";
  let firstTokenReceived = false;
  let finalMetrics = null;
  let sources = [];
  let hadError = false;
  let abortedByUser = false;

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: payloadMessages,
        stream: true,
        options: {
          temperature: Number(settings.temperature),
          num_predict: Number(settings.maxTokens),
        },
        systemPrompt: settings.systemPrompt || "",
        useRag: Boolean(settings.ragEnabled),
        topK: Number(settings.topK) || 4,
        ...(selectedDocIds.size > 0 ? { docIds: [...selectedDocIds] } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.error ||
          "Could not get a response from the local AI model. Please try again."
      );
    }

    if (!response.body) {
      throw new Error("The server returned an empty response stream.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let event;
        try {
          event = JSON.parse(trimmed);
        } catch {
          continue;
        }

        if (event.type === "error") {
          throw new Error(event.error || "An error occurred during generation.");
        }

        if (event.type === "sources" && Array.isArray(event.sources)) {
          sources = event.sources;
        }

        if (event.type === "token" && typeof event.content === "string") {
          if (!firstTokenReceived) {
            firstTokenReceived = true;
            streamBody.removeAttribute("role");
            streamBody.removeAttribute("aria-label");
          }
          accumulated += event.content;
          streamBody.textContent = accumulated;
          const cursor = document.createElement("span");
          cursor.className = "streaming-cursor";
          cursor.setAttribute("aria-hidden", "true");
          streamBody.appendChild(cursor);
          scrollToBottom();
        }

        if (event.type === "done" && event.metrics) {
          finalMetrics = event.metrics;
        }
      }
    }
  } catch (error) {
    if (error.name === "AbortError") {
      abortedByUser = true;
    } else {
      hadError = true;
      const isNetworkError =
        error instanceof TypeError &&
        error.message.toLowerCase().includes("fetch");

      const errorText = isNetworkError
        ? 'Cannot reach the local server. Make sure the app is running with "npm start".'
        : error.message || "Something went wrong. Please try again.";

      conv.messages.push({ role: "error", content: errorText });
      conv.updatedAt = new Date().toISOString();
      persistState();
    }
  } finally {
    streamRow.remove();

    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    setGeneratingState(false);

    if (!hadError && accumulated.trim()) {
      const assistantMsg = {
        role: "assistant",
        content: accumulated,
        stopped: abortedByUser,
        metrics: finalMetrics || null,
        sources: sources.length > 0 ? sources : undefined,
      };
      conv.messages.push(assistantMsg);
      conv.updatedAt = new Date().toISOString();

      if (finalMetrics && finalMetrics.durationMs > 0) {
        metrics = {
          lastDurationMs: finalMetrics.durationMs,
          lastTokensPerSec: finalMetrics.tokensPerSec,
          lastEvalCount: finalMetrics.evalCount,
          lastModel: finalMetrics.model || model,
        };
        saveMetrics(metrics);
        updateHeaderMetric();
      }

      conversations = [conv, ...conversations.filter((c) => c.id !== conv.id)];
      persistState();
      announce(abortedByUser ? "Generation stopped." : "New reply from Local AI.");
    } else if (abortedByUser && !accumulated.trim()) {
      announce("Generation stopped.");
    }

    renderHistory();
    renderMessages();
    messageInput.focus();
  }
}

async function sendMessage(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed || isGenerating) return;

  const conv = getActiveConversation();

  if (conv.messages.filter((m) => m.role === "user").length === 0) {
    conv.title = deriveTitleFromPrompt(trimmed);
  }

  conv.messages.push({ role: "user", content: trimmed });
  conv.updatedAt = new Date().toISOString();
  conversations = [conv, ...conversations.filter((c) => c.id !== conv.id)];
  persistState();

  messageInput.value = "";
  renderHistory();
  renderMessages();

  await streamAssistantResponse(conv);
}

async function regenerateLastResponse() {
  if (isGenerating) return;
  const conv = getActiveConversation();

  while (
    conv.messages.length > 0 &&
    conv.messages[conv.messages.length - 1].role !== "user"
  ) {
    conv.messages.pop();
  }
  if (conv.messages.length === 0) return;

  conv.updatedAt = new Date().toISOString();
  persistState();
  renderMessages();
  await streamAssistantResponse(conv);
}

async function editAndResend(userIndex, newText) {
  stopGeneration();
  const conv = getActiveConversation();
  if (userIndex < 0 || userIndex >= conv.messages.length) return;

  conv.messages = conv.messages.slice(0, userIndex + 1);
  conv.messages[userIndex] = { role: "user", content: newText };

  if (userIndex === 0) {
    conv.title = deriveTitleFromPrompt(newText);
  }

  conv.updatedAt = new Date().toISOString();
  persistState();
  renderHistory();
  renderMessages();
  await streamAssistantResponse(conv);
}

// ============================================================
// Backend Status, Models & Dashboard
// ============================================================

async function refreshStatus() {
  try {
    const response = await fetch("/api/status");
    if (!response.ok) throw new Error("Server error");
    const data = await response.json();

    if (typeof data.defaultModel === "string" && data.defaultModel.trim()) {
      serverDefaultModel = data.defaultModel.trim();
    }
    ollamaConnected = Boolean(data.ollamaConnected);
    installedModels = Array.isArray(data.models) ? data.models : [];
    ragState = data.rag || ragState;

    modelNameEl.textContent = getActiveModel();
    if (ollamaConnected) {
      ollamaStatusDot.className = "status-dot connected";
      ollamaStatusText.textContent = "Ollama Connected";
    } else {
      ollamaStatusDot.className = "status-dot disconnected";
      ollamaStatusText.textContent = "Ollama Disconnected";
    }
  } catch {
    ollamaConnected = false;
    ollamaStatusDot.className = "status-dot disconnected";
    ollamaStatusText.textContent = "Server Unavailable";
  }

  updateRagIndicators();
}

function renderDashboardValues() {
  dashModel.textContent = getActiveModel();

  dashOllamaStatus.textContent = ollamaConnected ? "Connected" : "Disconnected";
  dashOllamaStatus.className = `stat-value ${ollamaConnected ? "ok" : "bad"}`;

  if (!ragState.ragConnected) {
    dashRagStatus.textContent = "Offline";
    dashRagStatus.className = "stat-value bad";
  } else if (!ragState.embeddingReady) {
    dashRagStatus.textContent = "Needs Embed Model";
    dashRagStatus.className = "stat-value warn";
  } else {
    dashRagStatus.textContent = `Ready (${ragState.embeddingModel})`;
    dashRagStatus.className = "stat-value ok";
  }

  dashDuration.textContent = formatDuration(metrics.lastDurationMs);
  dashTps.textContent =
    typeof metrics.lastTokensPerSec === "number"
      ? `${metrics.lastTokensPerSec} tok/s`
      : "—";
  dashConversations.textContent = String(conversations.length);
  dashDocuments.textContent = String(ragState.documents || 0);
  dashChunks.textContent = String(ragState.chunks || 0);
}

async function openDashboard() {
  renderDashboardValues();
  dashboardDialog.showModal();
  await refreshStatus();
  renderDashboardValues();
}

// ============================================================
// PDF Documents Panel
// ============================================================

function renderIndexedDocuments() {
  indexedDocsList.replaceChildren();
  if (!indexedDocuments.length) {
    const empty = document.createElement("li");
    empty.className = "doc-empty";
    empty.textContent = "No PDF documents indexed yet.";
    indexedDocsList.appendChild(empty);
    return;
  }

  indexedDocuments.forEach((doc) => {
    const li = document.createElement("li");
    li.className = "doc-row";

    const label = document.createElement("label");
    label.className = "doc-select-label";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedDocIds.has(doc.doc_id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedDocIds.add(doc.doc_id);
      } else {
        selectedDocIds.delete(doc.doc_id);
      }
      updateRagIndicators();
    });

    const info = document.createElement("div");
    info.className = "doc-info";

    const name = document.createElement("span");
    name.className = "doc-filename";
    name.textContent = doc.filename;

    const meta = document.createElement("span");
    meta.className = "doc-meta";
    meta.textContent = `${doc.pages} page${doc.pages === 1 ? "" : "s"} · ${doc.chunks} chunks · ${formatBytes(
      doc.size_bytes
    )} · ${doc.embedding_model || ""}`;

    info.append(name, meta);
    label.append(checkbox, info);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn danger";
    removeBtn.setAttribute("aria-label", `Remove ${doc.filename}`);
    removeBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 6h18"/>
        <path d="M8 6V4h8v2"/>
        <path d="M19 6l-1 14H6L5 6"/>
      </svg>
    `;
    removeBtn.addEventListener("click", async () => {
      removeBtn.disabled = true;
      try {
        await deleteDocument(doc.doc_id);
        selectedDocIds.delete(doc.doc_id);
        await loadDocsPanelData();
      } catch (err) {
        pdfUploadStatus.textContent = err.message;
        pdfUploadStatus.className = "inline-status error";
      }
    });

    li.append(label, removeBtn);
    indexedDocsList.appendChild(li);
  });
}

async function loadDocsPanelData() {
  ragState = await fetchRagHealth();

  if (!ragState.ragConnected) {
    ragHealthBanner.className = "notice-banner error";
    ragHealthBanner.textContent =
      "PDF & RAG service is offline. Run start_rag.bat (or uvicorn rag_service.main:app --port 8000) to enable PDF uploads and RAG.";
    pdfUploadBtn.disabled = true;
  } else if (!ragState.embeddingReady) {
    ragHealthBanner.className = "notice-banner warn";
    ragHealthBanner.textContent =
      ragState.embeddingError ||
      'No Ollama embedding model installed. Run "ollama pull nomic-embed-text" to enable PDF indexing.';
    pdfUploadBtn.disabled = true;
  } else {
    ragHealthBanner.className = "notice-banner ok";
    ragHealthBanner.textContent = `RAG service ready · Using Ollama embedding model "${ragState.embeddingModel}"`;
    pdfUploadBtn.disabled = false;
  }

  if (ragState.ragConnected) {
    try {
      const data = await fetchDocuments();
      indexedDocuments = Array.isArray(data.documents) ? data.documents : [];
      ragState.documents = Number(data.total_documents || indexedDocuments.length);
      ragState.chunks = Number(data.total_chunks || 0);
      // Drop selections for removed documents
      const existingIds = new Set(indexedDocuments.map((d) => d.doc_id));
      selectedDocIds = new Set([...selectedDocIds].filter((id) => existingIds.has(id)));
    } catch {
      indexedDocuments = [];
    }
  } else {
    indexedDocuments = [];
  }

  renderIndexedDocuments();
  updateRagIndicators();
}

async function openDocsDialog() {
  pdfUploadStatus.textContent = "";
  pdfUploadStatus.className = "inline-status";
  docsDialog.showModal();
  await loadDocsPanelData();
}

// ============================================================
// Model Settings Panel
// ============================================================

function populateSettingsForm() {
  if (ollamaConnected) {
    settingsOllamaBanner.className = "notice-banner ok";
    settingsOllamaBanner.textContent = `Connected to Ollama · ${installedModels.length} local model${
      installedModels.length === 1 ? "" : "s"
    } installed.`;
  } else {
    settingsOllamaBanner.className = "notice-banner error";
    settingsOllamaBanner.textContent =
      "Ollama is disconnected. Start Ollama locally to list and switch models.";
  }

  settingsModelSelect.replaceChildren();
  const activeModel = getActiveModel();
  const modelNames = installedModels.map((m) => m.name);

  if (modelNames.length === 0) {
    const opt = document.createElement("option");
    opt.value = activeModel;
    opt.textContent = `${activeModel} (unavailable)`;
    settingsModelSelect.appendChild(opt);
  } else {
    installedModels.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.name;
      const details = [m.parameterSize, m.quantization].filter(Boolean).join(" ");
      opt.textContent = details ? `${m.name} (${details})` : m.name;
      settingsModelSelect.appendChild(opt);
    });
  }

  const isMissing = modelNames.length > 0 && !modelNames.includes(activeModel);
  if (isMissing) {
    const missingOpt = document.createElement("option");
    missingOpt.value = activeModel;
    missingOpt.textContent = `${activeModel} (not installed)`;
    settingsModelSelect.prepend(missingOpt);
    settingsModelWarning.textContent = `Selected model "${activeModel}" is not installed locally. Choose one of your installed models or pull it in Ollama.`;
    settingsModelWarning.hidden = false;
  } else {
    settingsModelWarning.hidden = true;
  }

  settingsModelSelect.value = activeModel;
  settingsTemp.value = String(settings.temperature);
  settingsTempValue.textContent = Number(settings.temperature).toFixed(1);
  settingsMaxTokens.value = String(settings.maxTokens);
  settingsTopK.value = String(settings.topK);
  settingsSystemPrompt.value = settings.systemPrompt || "";
}

async function openSettingsDialog() {
  populateSettingsForm();
  settingsDialog.showModal();
  await refreshStatus();
  populateSettingsForm();
}

// ============================================================
// Event Wiring
// ============================================================

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(messageInput.value);
});

messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    chatForm.requestSubmit();
  }
});

stopBtn.addEventListener("click", stopGeneration);
newChatBtn.addEventListener("click", startNewChat);

ragToggleCheckbox.addEventListener("change", () => {
  settings.ragEnabled = ragToggleCheckbox.checked;
  saveSettings(settings);
  updateRagIndicators();
});

chatMessages.addEventListener("click", (event) => {
  const copyBtn = event.target.closest(".copy-code-btn");
  if (copyBtn) {
    handleCopyCodeClick(copyBtn);
  }
});

// Mobile sidebar controls
sidebarOpenBtn.addEventListener("click", () => setSidebarOpen(true));
sidebarCloseBtn.addEventListener("click", () => setSidebarOpen(false));
sidebarBackdrop.addEventListener("click", () => setSidebarOpen(false));

// Header dialog buttons
openDocsBtn.addEventListener("click", openDocsDialog);
openSettingsBtn.addEventListener("click", openSettingsDialog);
openDashboardBtn.addEventListener("click", openDashboard);

docsCloseBtn.addEventListener("click", () => docsDialog.close());
settingsCloseBtn.addEventListener("click", () => settingsDialog.close());
dashboardCloseBtn.addEventListener("click", () => dashboardDialog.close());
dashRefreshBtn.addEventListener("click", async () => {
  await refreshStatus();
  renderDashboardValues();
});

// Rename dialog events
renameCancelBtn.addEventListener("click", () => renameDialog.close("cancel"));
renameDialog.addEventListener("close", () => {
  const action = renameDialog.returnValue;
  renameDialog.returnValue = "";
  if (action !== "save" || !dialogTargetChatId) return;

  const newTitle = renameInput.value.trim();
  const conv = conversations.find((c) => c.id === dialogTargetChatId);
  if (conv && newTitle) {
    conv.title = newTitle;
    conv.updatedAt = new Date().toISOString();
    persistState();
    renderHistory();
  }
  dialogTargetChatId = null;
});

// Delete dialog events
deleteDialog.addEventListener("close", () => {
  const action = deleteDialog.returnValue;
  deleteDialog.returnValue = "";
  if (action !== "delete" || !dialogTargetChatId) return;

  const targetId = dialogTargetChatId;
  dialogTargetChatId = null;

  if (targetId === activeConversationId) {
    stopGeneration();
  }

  conversations = conversations.filter((c) => c.id !== targetId);
  if (conversations.length === 0) {
    const fresh = createConversation("New chat");
    conversations = [fresh];
    activeConversationId = fresh.id;
  } else if (activeConversationId === targetId) {
    activeConversationId = conversations[0].id;
  }

  persistState();
  renderHistory();
  renderMessages();
});

// PDF upload form
pdfUploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const files = pdfFileInput.files;
  if (!files || files.length === 0) {
    pdfUploadStatus.textContent = "Select one or more PDF files first.";
    pdfUploadStatus.className = "inline-status error";
    return;
  }

  pdfUploadBtn.disabled = true;
  pdfUploadStatus.textContent = `Indexing ${files.length} PDF${files.length === 1 ? "" : "s"}…`;
  pdfUploadStatus.className = "inline-status";

  try {
    const result = await uploadPdfFiles(
      files,
      Number(chunkSizeInput.value) || 800,
      Number(chunkOverlapInput.value) || 150
    );
    const uploadedCount = (result.uploaded || []).length;
    const errorCount = (result.errors || []).length;

    if (errorCount > 0) {
      pdfUploadStatus.textContent = `Indexed ${uploadedCount}; ${errorCount} failed: ${result.errors[0].error}`;
      pdfUploadStatus.className = "inline-status error";
    } else {
      pdfUploadStatus.textContent = `Indexed ${uploadedCount} PDF${
        uploadedCount === 1 ? "" : "s"
      } successfully.`;
      pdfUploadStatus.className = "inline-status";
    }

    pdfFileInput.value = "";
    await loadDocsPanelData();
  } catch (error) {
    pdfUploadStatus.textContent = error.message;
    pdfUploadStatus.className = "inline-status error";
  } finally {
    pdfUploadBtn.disabled = !ragState.embeddingReady;
  }
});

// Settings form events
settingsTemp.addEventListener("input", () => {
  settingsTempValue.textContent = Number(settingsTemp.value).toFixed(1);
});

settingsResetBtn.addEventListener("click", () => {
  settings = { ...DEFAULT_SETTINGS, model: serverDefaultModel, ragEnabled: settings.ragEnabled };
  saveSettings(settings);
  populateSettingsForm();
  modelNameEl.textContent = getActiveModel();
});

settingsForm.addEventListener("submit", () => {
  settings = {
    ...settings,
    model: settingsModelSelect.value || serverDefaultModel,
    temperature: Math.min(2, Math.max(0, Number(settingsTemp.value))),
    maxTokens: Math.min(8192, Math.max(64, Math.round(Number(settingsMaxTokens.value) || 1024))),
    topK: Math.min(12, Math.max(1, Math.round(Number(settingsTopK.value) || 4))),
    systemPrompt: settingsSystemPrompt.value.trim(),
  };
  saveSettings(settings);
  modelNameEl.textContent = getActiveModel();
});

// Initialize
ensureActiveConversation();
updateHeaderMetric();
renderHistory();
renderMessages();
refreshStatus();
messageInput.focus();
