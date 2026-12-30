// ============================================================
// Safe Markdown Rendering + Syntax Highlighting + Copy Code
// Uses locally served marked, DOMPurify, and highlight.js.
// ============================================================

import { reportCopyFeedback } from "./ui.js";

let configured = false;
let codeBlockCounter = 0;

function ensureMarkedConfigured() {
  if (configured) return;
  if (typeof window.marked === "undefined") return;

  window.marked.setOptions({
    gfm: true,
    breaks: true,
    headerIds: false,
    mangle: false,
  });

  configured = true;
}

/**
 * Safely render Markdown into sanitized HTML inside a target container,
 * highlighting code blocks and attaching Copy Code buttons.
 */
export function renderMarkdownInto(container, markdownText) {
  ensureMarkedConfigured();

  const source = typeof markdownText === "string" ? markdownText : "";

  if (typeof window.marked === "undefined" || typeof window.DOMPurify === "undefined") {
    container.textContent = source;
    return;
  }

  const rawHtml = window.marked.parse(source);
  const cleanHtml = window.DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "form"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
  });

  container.innerHTML = cleanHtml;

  // Open links safely in a new tab without exposing window.opener
  container.querySelectorAll("a[href]").forEach((anchor) => {
    const href = anchor.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href)) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  });

  // Enhance fenced code blocks with syntax highlighting + copy button
  container.querySelectorAll("pre").forEach((pre) => {
    const code = pre.querySelector("code");
    if (!code) return;

    // Extract language label from class="language-xyz"
    let langLabel = "code";
    const langClass = [...code.classList].find((cls) => cls.startsWith("language-"));
    if (langClass) {
      langLabel = langClass.replace("language-", "").toLowerCase();
    }

    if (typeof window.hljs !== "undefined") {
      try {
        if (langClass && window.hljs.getLanguage(langLabel)) {
          const result = window.hljs.highlight(code.textContent || "", {
            language: langLabel,
          });
          code.innerHTML = result.value;
          code.classList.add("hljs");
        } else {
          const result = window.hljs.highlightAuto(code.textContent || "");
          code.innerHTML = result.value;
          code.classList.add("hljs");
          if (langLabel === "code" && result.language) {
            langLabel = result.language;
          }
        }
      } catch {
        // Leave code as plain text if highlighting fails
      }
    }

    codeBlockCounter += 1;
    const codeId = `code-snippet-${codeBlockCounter}`;
    code.id = codeId;
    pre.setAttribute("tabindex", "0");

    // Wrap <pre> with header containing language badge and Copy Code button
    const wrapper = document.createElement("div");
    wrapper.className = "code-block copyable";

    const header = document.createElement("div");
    header.className = "code-block-header";

    const langBadge = document.createElement("span");
    langBadge.className = "code-lang";
    langBadge.textContent = langLabel;

    const copyWrap = document.createElement("span");
    copyWrap.className = "copy";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-code-btn";
    copyBtn.setAttribute("aria-label", `Copy ${langLabel} code`);
    copyBtn.dataset.copyTarget = codeId;
    copyBtn.innerHTML = `
      <svg class="icon-copy" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="9" y="9" width="13" height="13" rx="2"/>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
      </svg>
      <svg class="icon-check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 6 9 17l-5-5"/>
      </svg>
      <span class="copy-label">Copy code</span>
    `;

    const tip = document.createElement("span");
    tip.className = "copy-tip";
    tip.setAttribute("role", "status");

    copyWrap.append(copyBtn, tip);
    header.append(langBadge, copyWrap);

    pre.replaceWith(wrapper);
    wrapper.append(header, pre);
  });
}

/**
 * Copy a code snippet referenced by a .copy-code-btn click.
 */
export async function handleCopyCodeClick(button) {
  const targetId = button.dataset.copyTarget;
  const target = targetId ? document.getElementById(targetId) : null;
  if (!target) return;

  const text = target.innerText || target.textContent || "";
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    reportCopyFeedback(button, true);
  } catch {
    reportCopyFeedback(button, false);
  }
}
