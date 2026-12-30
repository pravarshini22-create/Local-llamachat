"""Configuration for the local FastAPI PDF & RAG service."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("RAG_DATA_DIR", str(BASE_DIR / "rag_data")))
CHROMA_DIR = DATA_DIR / "chroma"
UPLOADS_DIR = DATA_DIR / "uploads"
REGISTRY_PATH = DATA_DIR / "documents.json"

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
# Leave empty to auto-detect any installed Ollama model with embedding capability.
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "").strip()

RAG_HOST = os.getenv("RAG_HOST", "127.0.0.1")
RAG_PORT = int(os.getenv("RAG_PORT", "8000"))

MAX_PDF_MB = int(os.getenv("MAX_PDF_MB", "25"))
MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024
MAX_PDF_PAGES = int(os.getenv("MAX_PDF_PAGES", "500"))

DEFAULT_CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "800"))
DEFAULT_CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "150"))

# Maximum cosine distance allowed for a chunk to be considered relevant.
# ChromaDB cosine distance = 1 - cosine_similarity (0 is identical, 1 is orthogonal).
MAX_COSINE_DISTANCE = float(os.getenv("MAX_COSINE_DISTANCE", "0.75"))

COLLECTION_NAME = os.getenv("CHROMA_COLLECTION", "local_rag_documents")

# Ensure storage directories exist locally
DATA_DIR.mkdir(parents=True, exist_ok=True)
CHROMA_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
