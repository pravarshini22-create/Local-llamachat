const express = require("express");
const path = require("path");

const app = express();

// Restrict the server to localhost only (never exposed publicly)
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;

// Local Ollama API base URL (configurable via environment variable)
const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/+$/, "");
const OLLAMA_CHAT_URL = `${OLLAMA_BASE_URL}/api/chat`;
const OLLAMA_TAGS_URL = `${OLLAMA_BASE_URL}/api/tags`;

// Default model tag — matches the model installed locally on this machine
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2:1b";

// Local Python FastAPI RAG service base URL
const RAG_SERVICE_URL = (process.env.RAG_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

// Maximum time to wait for a single Ollama request (3 minutes)
const REQUEST_TIMEOUT_MS = 180000;

// Allowed conversation roles sent to Ollama
const ALLOWED_ROLES = new Set(["user", "assistant", "system"]);

app.disable("x-powered-by");

// Stream raw multipart PDF uploads directly to FastAPI BEFORE express.json() runs
app.post("/api/rag/upload", async (req, res) => {
  const contentType = req.headers["content-type"] || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return res.status(400).json({ error: "Expected a multipart/form-data PDF upload." });
  }

  try {
    const ragResponse = await fetch(`${RAG_SERVICE_URL}/documents/upload`, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
      },
      body: req,
      duplex: "half",
      signal: AbortSignal.timeout(180000),
    });

    const data = await ragResponse.json().catch(() => ({}));
    if (!ragResponse.ok) {
      return res.status(ragResponse.status).json({
        error: data.detail || data.error || "Failed to process uploaded PDF.",
      });
    }
    return res.status(200).json(data);
  } catch (error) {
    console.error("RAG upload proxy error:", error.message);
    return res.status(503).json({
      error: "PDF & RAG service is not running. Start it with start_rag.bat or uvicorn on port 8000.",
    });
  }
});

// Parse incoming JSON request bodies for all other routes
app.use(express.json({ limit: "2mb" }));

// Handle malformed JSON cleanly without exposing stack traces
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      error: "Invalid request format. Please send valid JSON.",
    });
  }
  return next(err);
});

// Serve locally installed frontend libraries (works offline, no CDN required)
app.get("/vendor/marked.umd.js", (req, res) => {
  res.sendFile(path.join(__dirname, "node_modules/marked/lib/marked.umd.js"));
});
app.get("/vendor/purify.min.js", (req, res) => {
  res.sendFile(path.join(__dirname, "node_modules/dompurify/dist/purify.min.js"));
});
app.get("/vendor/highlight.min.js", (req, res) => {
  res.sendFile(path.join(__dirname, "node_modules/@highlightjs/cdn-assets/highlight.min.js"));
});
app.get("/vendor/github-dark.min.css", (req, res) => {
  res.sendFile(
    path.join(__dirname, "node_modules/@highlightjs/cdn-assets/styles/github-dark.min.css")
  );
});

// Serve static frontend files from the public folder
app.use(express.static(path.join(__dirname, "public")));

/**
 * Helper to fetch locally installed Ollama models and connection state.
 */
async function fetchOllamaModels() {
  try {
    const response = await fetch(OLLAMA_TAGS_URL, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      return {
        connected: false,
        models: [],
        error: `Ollama returned status ${response.status}.`,
      };
    }
    const data = await response.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => ({
          name: m.name,
          size: m.size || 0,
          parameterSize: m.details?.parameter_size || "",
          quantization: m.details?.quantization_level || "",
          capabilities: Array.isArray(m.capabilities) ? m.capabilities : [],
        }))
      : [];
    return { connected: true, models, error: null };
  } catch {
    return {
      connected: false,
      models: [],
      error: "Could not connect to Ollama. Make sure Ollama is running locally.",
    };
  }
}

/**
 * Helper to inspect the optional Python FastAPI RAG service health.
 */
async function fetchRagHealth() {
  try {
    const response = await fetch(`${RAG_SERVICE_URL}/health`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) {
      return {
        ragConnected: false,
        embeddingReady: false,
        embeddingModel: null,
        availableEmbeddingModels: [],
        embeddingError: `RAG service returned status ${response.status}.`,
        documents: 0,
        chunks: 0,
      };
    }
    const data = await response.json();
    return {
      ragConnected: true,
      embeddingReady: Boolean(data.embedding_ready),
      embeddingModel: data.embedding_model || null,
      availableEmbeddingModels: Array.isArray(data.available_embedding_models)
        ? data.available_embedding_models
        : [],
      embeddingError: data.embedding_error || null,
      maxPdfMb: data.max_pdf_mb || 25,
      defaultChunkSize: data.default_chunk_size || 800,
      defaultChunkOverlap: data.default_chunk_overlap || 150,
      documents: Number(data.documents || 0),
      chunks: Number(data.chunks || 0),
    };
  } catch {
    return {
      ragConnected: false,
      embeddingReady: false,
      embeddingModel: null,
      availableEmbeddingModels: [],
      embeddingError:
        "PDF & RAG service is offline. Run the FastAPI service on port 8000 to index and query PDFs.",
      documents: 0,
      chunks: 0,
    };
  }
}

/**
 * Validate and sanitize chat messages from the frontend.
 */
function sanitizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { error: "Please enter a message before sending." };
  }

  const sanitized = [];
  for (const msg of rawMessages) {
    if (
      !msg ||
      typeof msg !== "object" ||
      !ALLOWED_ROLES.has(msg.role) ||
      typeof msg.content !== "string"
    ) {
      return { error: "Invalid message format in conversation history." };
    }

    const trimmedContent = msg.content.trim();
    if (!trimmedContent) {
      return { error: "Messages cannot be empty." };
    }

    sanitized.push({
      role: msg.role,
      content: trimmedContent,
    });
  }

  const lastMessage = sanitized[sanitized.length - 1];
  if (lastMessage.role !== "user") {
    return { error: "The latest message must be from the user." };
  }

  return { messages: sanitized };
}

/**
 * Clamp numeric generation options safely.
 */
function sanitizeOptions(rawOptions) {
  const options = {};
  if (rawOptions && typeof rawOptions === "object") {
    if (typeof rawOptions.temperature === "number" && Number.isFinite(rawOptions.temperature)) {
      options.temperature = Math.min(2, Math.max(0, rawOptions.temperature));
    }
    if (typeof rawOptions.num_predict === "number" && Number.isFinite(rawOptions.num_predict)) {
      options.num_predict = Math.min(8192, Math.max(64, Math.round(rawOptions.num_predict)));
    }
  }
  return options;
}

/**
 * Compute real generation metrics from Ollama's final response object.
 */
function buildMetrics(ollamaData, elapsedMs, model) {
  const evalCount =
    typeof ollamaData?.eval_count === "number" ? ollamaData.eval_count : null;
  const evalDurationNs =
    typeof ollamaData?.eval_duration === "number" ? ollamaData.eval_duration : null;
  const promptEvalCount =
    typeof ollamaData?.prompt_eval_count === "number" ? ollamaData.prompt_eval_count : null;

  let tokensPerSec = null;
  if (evalCount !== null && evalDurationNs !== null && evalDurationNs > 0) {
    tokensPerSec = Number((evalCount / (evalDurationNs / 1e9)).toFixed(2));
  } else if (evalCount !== null && elapsedMs > 0) {
    tokensPerSec = Number((evalCount / (elapsedMs / 1000)).toFixed(2));
  }

  return {
    durationMs: Math.round(elapsedMs),
    evalCount,
    evalDurationNs,
    promptEvalCount,
    tokensPerSec,
    model,
  };
}

/**
 * Build a grounded system prompt from retrieved ChromaDB chunks.
 */
function buildRagSystemPrompt(baseSystemPrompt, matches) {
  const contextBlocks = matches
    .map(
      (m, i) =>
        `[Source ${i + 1}: ${m.filename}, p. ${m.page}]\n${m.text}`
    )
    .join("\n\n---\n\n");

  const instructions = [
    baseSystemPrompt,
    "You are answering a question using ONLY the retrieved document excerpts below.",
    "Rules:",
    "1. Base every factual claim strictly on the excerpts below.",
    '2. Cite sources inline like [filename, p. page] when referencing a fact.',
    '3. If the answer is NOT present in the excerpts, clearly reply: "I could not find this information in the uploaded documents." Do NOT invent or assume facts.',
    "",
    "Retrieved Document Excerpts:",
    contextBlocks,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  return instructions.trim();
}

/**
 * Convert technical Ollama/fetch errors into friendly messages for the UI.
 */
function formatOllamaError(error, model) {
  if (error.name === "TimeoutError") {
    return {
      status: 504,
      message: "The local AI model took too long to respond. Please try a shorter prompt.",
    };
  }
  const causeCode = error.cause && error.cause.code;
  if (
    causeCode === "ECONNREFUSED" ||
    (typeof error.message === "string" && error.message.toLowerCase().includes("fetch failed"))
  ) {
    return {
      status: 503,
      message: "Could not connect to Ollama. Please make sure Ollama is running locally and try again.",
    };
  }
  return {
    status: 500,
    message: `Something went wrong while communicating with "${model}".`,
  };
}

// ============================================================
// Status, Models & RAG Proxy Endpoints
// ============================================================

app.get("/api/info", async (req, res) => {
  const [ollama, rag] = await Promise.all([fetchOllamaModels(), fetchRagHealth()]);
  res.json({
    model: DEFAULT_OLLAMA_MODEL,
    ollamaConnected: ollama.connected,
    ollamaUrl: OLLAMA_BASE_URL,
    ragConnected: rag.ragConnected,
    embeddingReady: rag.embeddingReady,
    embeddingModel: rag.embeddingModel,
    documents: rag.documents,
    chunks: rag.chunks,
  });
});

app.get("/api/status", async (req, res) => {
  const [ollama, rag] = await Promise.all([fetchOllamaModels(), fetchRagHealth()]);
  res.json({
    defaultModel: DEFAULT_OLLAMA_MODEL,
    ollamaConnected: ollama.connected,
    ollamaError: ollama.error,
    models: ollama.models,
    rag,
  });
});

app.get("/api/models", async (req, res) => {
  const ollama = await fetchOllamaModels();
  res.status(ollama.connected ? 200 : 503).json(ollama);
});

app.get("/api/rag/health", async (req, res) => {
  const rag = await fetchRagHealth();
  res.json(rag);
});

app.get("/api/rag/documents", async (req, res) => {
  try {
    const ragResponse = await fetch(`${RAG_SERVICE_URL}/documents`, {
      signal: AbortSignal.timeout(5000),
    });
    const data = await ragResponse.json().catch(() => ({}));
    if (!ragResponse.ok) {
      return res.status(ragResponse.status).json({
        error: data.detail || "Failed to list documents.",
      });
    }
    return res.json(data);
  } catch {
    return res.status(503).json({
      error: "PDF & RAG service is not running. Start it on port 8000 to view indexed PDFs.",
      documents: [],
      total_documents: 0,
      total_chunks: 0,
    });
  }
});

app.delete("/api/rag/documents/:docId", async (req, res) => {
  const docId = String(req.params.docId || "").trim();
  if (!/^doc_[a-f0-9]+$/i.test(docId)) {
    return res.status(400).json({ error: "Invalid document ID." });
  }

  try {
    const ragResponse = await fetch(
      `${RAG_SERVICE_URL}/documents/${encodeURIComponent(docId)}`,
      {
        method: "DELETE",
        signal: AbortSignal.timeout(10000),
      }
    );
    const data = await ragResponse.json().catch(() => ({}));
    if (!ragResponse.ok) {
      return res.status(ragResponse.status).json({
        error: data.detail || "Failed to delete document.",
      });
    }
    return res.json(data);
  } catch {
    return res.status(503).json({
      error: "PDF & RAG service is not running.",
    });
  }
});

// ============================================================
// Chat Endpoint (Streaming NDJSON + Optional RAG Grounding)
// ============================================================

app.post("/api/chat", async (req, res) => {
  const body = req.body || {};
  const { messages: sanitizedMessages, error: validationError } = sanitizeMessages(body.messages);

  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const requestedModel =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : DEFAULT_OLLAMA_MODEL;

  const shouldStream = body.stream !== false;
  const options = sanitizeOptions(body.options);
  const baseSystemPrompt =
    typeof body.systemPrompt === "string" ? body.systemPrompt.trim() : "";

  const useRag = body.useRag === true;
  const topK =
    typeof body.topK === "number" && Number.isFinite(body.topK)
      ? Math.min(12, Math.max(1, Math.round(body.topK)))
      : 4;
  const docIds = Array.isArray(body.docIds)
    ? body.docIds.filter((id) => typeof id === "string" && /^doc_[a-f0-9]+$/i.test(id))
    : null;

  let ragSources = [];
  let effectiveSystemPrompt = baseSystemPrompt;

  // Retrieve relevant PDF chunks before calling Ollama when RAG mode is enabled
  if (useRag) {
    const latestQuestion = sanitizedMessages[sanitizedMessages.length - 1].content;
    try {
      const ragResp = await fetch(`${RAG_SERVICE_URL}/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: latestQuestion,
          top_k: topK,
          ...(docIds && docIds.length > 0 ? { doc_ids: docIds } : {}),
        }),
        signal: AbortSignal.timeout(30000),
      });

      const ragData = await ragResp.json().catch(() => ({}));
      if (!ragResp.ok) {
        return res.status(ragResp.status).json({
          error:
            ragData.detail ||
            "Could not search your uploaded PDF documents. Check the RAG service and embedding model.",
        });
      }

      if ((ragData.total_chunks || 0) === 0) {
        return res.status(400).json({
          error: "No PDF documents are indexed yet. Upload a PDF first or turn off PDF RAG mode.",
        });
      }

      const matches = Array.isArray(ragData.matches) ? ragData.matches : [];
      if (matches.length === 0) {
        const notFoundText =
          "I could not find relevant information for that question in the uploaded documents. Please try rephrasing your question or upload a PDF that covers this topic.";
        if (!shouldStream) {
          return res.json({ reply: notFoundText, sources: [], metrics: null });
        }
        res.status(200);
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
        res.write(`${JSON.stringify({ type: "sources", sources: [] })}\n`);
        res.write(`${JSON.stringify({ type: "token", content: notFoundText })}\n`);
        res.write(
          `${JSON.stringify({
            type: "done",
            metrics: { durationMs: 0, evalCount: null, tokensPerSec: null, model: requestedModel },
          })}\n`
        );
        return res.end();
      }

      ragSources = matches.map((m) => ({
        docId: m.doc_id,
        filename: m.filename,
        page: m.page,
        score: m.score,
        snippet: m.snippet,
      }));
      effectiveSystemPrompt = buildRagSystemPrompt(baseSystemPrompt, matches);
    } catch (error) {
      console.error("RAG query error:", error.message);
      return res.status(503).json({
        error:
          "PDF & RAG service is not running. Start the Python RAG service on port 8000 or disable PDF RAG mode.",
      });
    }
  }

  // Build final message list with optional system prompt
  const finalMessages = [];
  if (effectiveSystemPrompt) {
    finalMessages.push({ role: "system", content: effectiveSystemPrompt });
  }
  for (const msg of sanitizedMessages) {
    if (msg.role !== "system") {
      finalMessages.push(msg);
    }
  }

  const payload = {
    model: requestedModel,
    messages: finalMessages,
    stream: shouldStream,
    ...(Object.keys(options).length > 0 ? { options } : {}),
  };

  // Wire client disconnect to abort Ollama generation immediately
  const abortController = new AbortController();
  const timeoutId = setTimeout(() => abortController.abort(), REQUEST_TIMEOUT_MS);
  let clientDisconnected = false;

  res.on("close", () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      abortController.abort();
    }
  });

  const startedAt = Date.now();

  try {
    const ollamaResponse = await fetch(OLLAMA_CHAT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: abortController.signal,
    });

    if (!ollamaResponse.ok) {
      const errorText = await ollamaResponse.text().catch(() => "");
      console.error(`Ollama API returned status ${ollamaResponse.status}:`, errorText);

      const isMissingModel =
        ollamaResponse.status === 404 || errorText.toLowerCase().includes("not found");

      const status = isMissingModel ? 404 : 502;
      const message = isMissingModel
        ? `The model "${requestedModel}" was not found in Ollama. Run "ollama pull ${requestedModel}" or pick an installed model in Settings.`
        : "Ollama could not process your message right now. Please try again.";

      return res.status(status).json({ error: message });
    }

    // Backwards-compatible non-streaming JSON mode
    if (!shouldStream) {
      const data = await ollamaResponse.json();
      const reply = data?.message?.content;

      if (typeof reply !== "string" || !reply.trim()) {
        console.error("Unexpected Ollama response payload:", data);
        return res.status(502).json({
          error: "Received an empty response from the local model. Please try again.",
        });
      }

      const metrics = buildMetrics(data, Date.now() - startedAt, requestedModel);
      return res.json({ reply, sources: ragSources, metrics });
    }

    // Streaming NDJSON response
    res.status(200);
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");

    const writeEvent = (obj) => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(`${JSON.stringify(obj)}\n`);
      }
    };

    if (useRag && ragSources.length > 0) {
      writeEvent({ type: "sources", sources: ragSources });
    }

    if (!ollamaResponse.body) {
      writeEvent({ type: "error", error: "Ollama returned an empty stream." });
      return res.end();
    }

    const reader = ollamaResponse.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let finalChunk = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          continue;
        }

        if (parsed.error) {
          console.error("Ollama stream error:", parsed.error);
          writeEvent({
            type: "error",
            error: "Ollama encountered an error while generating a response.",
          });
          return res.end();
        }

        const token = parsed?.message?.content;
        if (typeof token === "string" && token.length > 0) {
          writeEvent({ type: "token", content: token });
        }

        if (parsed.done) {
          finalChunk = parsed;
        }
      }
    }

    const remaining = (buffer + decoder.decode()).trim();
    if (remaining) {
      try {
        const parsed = JSON.parse(remaining);
        const token = parsed?.message?.content;
        if (typeof token === "string" && token.length > 0) {
          writeEvent({ type: "token", content: token });
        }
        if (parsed.done) {
          finalChunk = parsed;
        }
      } catch {
        // Ignore malformed trailing bytes
      }
    }

    const metrics = buildMetrics(finalChunk, Date.now() - startedAt, requestedModel);
    writeEvent({ type: "done", metrics });
    return res.end();
  } catch (error) {
    if (clientDisconnected) {
      return;
    }

    console.error("Error communicating with Ollama:", error.message);

    const mapped =
      error.name === "AbortError"
        ? {
            status: 504,
            message: "Generation timed out. Please try a shorter prompt or check Ollama.",
          }
        : formatOllamaError(error, requestedModel);

    if (res.headersSent) {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify({ type: "error", error: mapped.message })}\n`);
        res.end();
      }
      return;
    }

    return res.status(mapped.status).json({ error: mapped.message });
  } finally {
    clearTimeout(timeoutId);
  }
});

// Start the server bound strictly to localhost
app.listen(PORT, HOST, () => {
  console.log(`Local Llama Chat is running at http://localhost:${PORT}`);
  console.log(`Default Ollama model: ${DEFAULT_OLLAMA_MODEL}`);
  console.log(`RAG service URL: ${RAG_SERVICE_URL}`);
});
