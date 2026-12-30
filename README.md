# Local Llama Chat

Privacy-focused local AI chatbot powered by **Ollama**, **Llama 3.2**, **ChromaDB**, and **PDF RAG** with streaming responses, citations, and saved chat history.

Everything runs on your own machine (`localhost`) — no cloud AI services, no API keys, and no external CDNs required.

---

## Features

- **Streaming AI Chat** — Displays tokens in real time from your local Ollama model with a **Stop** button to cancel generation immediately.
- **Conversation History** — Create, switch, rename, and delete conversations; saved locally in your browser via `localStorage`.
- **Rich Message Controls** — Copy responses, regenerate the latest reply, edit and resend user messages, `Enter` to send / `Shift + Enter` for new lines.
- **Markdown & Code Highlighting** — Safe offline Markdown rendering (`marked` + `DOMPurify`) with `highlight.js` syntax highlighting and **Copy code** buttons.
- **PDF Upload & Local RAG** — Upload multiple PDFs, extract text page-by-page (`pypdf`), recursively chunk with configurable size and overlap, embed with Ollama, store locally in **ChromaDB**, and answer questions with `[filename, p. page]` citations.
- **Grounded Responses** — Filters out low-relevance chunks and explicitly states when an answer is not found in the uploaded documents.
- **Model Settings Panel** — Switch between locally installed Ollama models, adjust temperature, max response tokens, RAG Top-K, and system prompt.
- **Performance Dashboard** — Displays current model, Ollama & RAG service status, last response time, tokens/sec, conversation count, uploaded documents, and indexed chunks.
- **Responsive Dark UI** — Clean deep-navy interface built with vanilla HTML, CSS, and JavaScript.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Vanilla HTML, CSS, JavaScript (`localStorage`) |
| Markdown & Highlighting | `marked`, `DOMPurify`, `@highlightjs/cdn-assets` (served locally) |
| Main Backend | Node.js, Express (`127.0.0.1:3000`) |
| PDF & RAG Backend | Python, FastAPI, Uvicorn, HTTPX (`127.0.0.1:8000`) |
| PDF Processing | `pypdf` + custom recursive character chunker |
| Vector Database | ChromaDB (`PersistentClient`, cosine similarity) |
| Local AI Runtime | Ollama (`localhost:11434`) |

---

## Project Structure

```text
Local-llamachat/
├── public/
│   ├── index.html          # Main UI & native modal dialogs
│   ├── style.css           # Dark-navy responsive styling
│   ├── script.js           # Chat, streaming, RAG & settings controller
│   └── js/
│       ├── markdown.js     # Marked + DOMPurify + highlight.js + copy code
│       ├── rag.js          # Client wrapper for /api/rag/* endpoints
│       ├── storage.js      # localStorage persistence helper
│       └── ui.js           # Copy feedback & formatting helpers
├── rag_service/
│   ├── main.py             # FastAPI endpoints (/health, /documents, /query)
│   ├── config.py           # Environment-variable configuration
│   ├── pdf_processor.py    # PDF validation & page-by-page extraction
│   ├── chunker.py          # Recursive text splitter preserving page numbers
│   ├── embeddings.py       # Ollama /api/embed client & model detection
│   ├── vector_store.py     # ChromaDB persistence & cosine similarity search
│   └── requirements.txt    # Python dependencies
├── server.js               # Express server, Ollama streaming & RAG proxy
├── start_rag.bat           # Windows helper to launch the FastAPI service
├── package.json            # Node.js dependencies & start script
└── .gitignore
```

Local runtime data (`rag_data/` with ChromaDB storage and uploaded PDFs) is created automatically and excluded from Git.

---

## Prerequisites

- [Node.js](https://nodejs.org/) (v18+ recommended; uses built-in `fetch`)
- [Python](https://www.python.org/) 3.10+ (for PDF processing & RAG)
- [Ollama](https://ollama.com/) installed locally

Pull the chat model (and optionally an embedding model to enable PDF RAG):

```bash
ollama pull llama3.2:1b
ollama pull nomic-embed-text
```

> **Note:** Chat works with `llama3.2:1b` alone. An embedding model such as `nomic-embed-text` is required for indexing and querying PDFs because `llama3.2:1b` only supports chat/tools, not embeddings.

---

## Setup & Installation

### 1. Clone the repository

```bash
git clone https://github.com/pravarshini22-create/Local-llamachat.git
cd Local-llamachat
```

### 2. Install Node.js dependencies

```bash
npm install
```

### 3. Set up the Python RAG service (optional, for PDF uploads)

```bash
python -m venv .venv
```

Activate/install dependencies:

- **Windows (PowerShell/CMD):**
  ```powershell
  .venv\Scripts\python.exe -m pip install -r rag_service\requirements.txt
  ```
- **macOS / Linux:**
  ```bash
  .venv/bin/python -m pip install -r rag_service/requirements.txt
  ```

---

## Running Locally

1. **Start Ollama** (if it isn't already running):
   ```bash
   ollama serve
   ```

2. **Start the Python PDF & RAG service** (Terminal 1):
   - Windows:
     ```powershell
     .\start_rag.bat
     ```
   - macOS / Linux:
     ```bash
     .venv/bin/python -m uvicorn rag_service.main:app --host 127.0.0.1 --port 8000
     ```

3. **Start the Node.js Express app** (Terminal 2):
   ```bash
   npm start
   ```
   *(On Windows PowerShell, if `npm.ps1` is blocked by execution policy, run `npm.cmd start`.)*

4. **Open in your browser:**
   `http://localhost:3000`

---

## Using PDF RAG

1. Open **PDF Docs** in the top header.
2. Upload one or more `.pdf` files and adjust **Chunk size** / **Chunk overlap** if needed.
3. Click **Upload & Index** (requires the FastAPI service running and an Ollama embedding model installed).
4. Enable **Answer from uploaded PDFs (RAG)** above the message box and ask questions.
   - Check specific PDFs in **PDF Docs** to filter search, or leave all unchecked to search across every indexed PDF.

---

## Configuration (Environment Variables)

### Express backend (`server.js`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Local web server port (bound to `127.0.0.1`) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama API URL |
| `OLLAMA_MODEL` | `llama3.2:1b` | Default chat model tag |
| `RAG_SERVICE_URL` | `http://127.0.0.1:8000` | FastAPI RAG service URL |

### Python RAG service (`rag_service/config.py`)

| Variable | Default | Description |
| --- | --- | --- |
| `RAG_HOST` | `127.0.0.1` | FastAPI bind host |
| `RAG_PORT` | `8000` | FastAPI port |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama API URL |
| `EMBEDDING_MODEL` | *(auto-detect)* | Override Ollama embedding model |
| `MAX_PDF_MB` | `25` | Max PDF upload size in MB |
| `MAX_PDF_PAGES` | `500` | Max pages per PDF |
| `CHUNK_SIZE` | `800` | Default chunk size (characters) |
| `CHUNK_OVERLAP` | `150` | Default chunk overlap (characters) |
| `MAX_COSINE_DISTANCE` | `0.75` | Relevance cutoff for retrieved chunks |
| `RAG_DATA_DIR` | `./rag_data` | Directory for ChromaDB & uploaded PDFs |

---

## Privacy & Security

- Both servers bind strictly to `127.0.0.1` (localhost only).
- Uploaded PDFs, embeddings, ChromaDB storage (`rag_data/`), and chat history (`localStorage`) stay on your computer.
- Rendered Markdown is sanitized with `DOMPurify` to prevent XSS.
- No cloud APIs, telemetry, or hardcoded credentials are used.
