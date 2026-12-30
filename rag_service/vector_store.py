"""Persistent ChromaDB vector store and local document registry."""

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import chromadb

from .chunker import TextChunk
from .config import CHROMA_DIR, COLLECTION_NAME, MAX_COSINE_DISTANCE, REGISTRY_PATH


class VectorStore:
    """Manages local persistent ChromaDB embeddings and document metadata."""

    def __init__(self) -> None:
        self.client = chromadb.PersistentClient(path=str(CHROMA_DIR))
        self.collection = self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )
        self._ensure_registry()

    def _ensure_registry(self) -> None:
        if not REGISTRY_PATH.exists():
            self._write_registry({})

    def _read_registry(self) -> Dict[str, Dict[str, Any]]:
        try:
            data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def _write_registry(self, registry: Dict[str, Dict[str, Any]]) -> None:
        REGISTRY_PATH.write_text(json.dumps(registry, indent=2), encoding="utf-8")

    def list_documents(self) -> List[Dict[str, Any]]:
        registry = self._read_registry()
        docs = list(registry.values())
        docs.sort(key=lambda d: d.get("uploaded_at", ""), reverse=True)
        return docs

    def get_stats(self) -> Dict[str, int]:
        registry = self._read_registry()
        try:
            chunk_count = int(self.collection.count())
        except Exception:
            chunk_count = sum(int(d.get("chunks", 0)) for d in registry.values())
        return {
            "documents": len(registry),
            "chunks": chunk_count,
        }

    def add_document(
        self,
        filename: str,
        size_bytes: int,
        pages: int,
        chunks: List[TextChunk],
        embeddings: List[List[float]],
        embedding_model: str,
        chunk_size: int,
        chunk_overlap: int,
    ) -> Dict[str, Any]:
        if len(chunks) != len(embeddings):
            raise ValueError("Chunks and embeddings count mismatch.")

        doc_id = f"doc_{uuid.uuid4().hex[:12]}"
        ids = [f"{doc_id}_{chunk.chunk_index}" for chunk in chunks]
        documents = [chunk.text for chunk in chunks]
        metadatas = [
            {
                "doc_id": doc_id,
                "filename": filename,
                "page": chunk.page,
                "chunk_index": chunk.chunk_index,
                "embedding_model": embedding_model,
            }
            for chunk in chunks
        ]

        # Insert into ChromaDB in safe batches
        batch_size = 100
        for start in range(0, len(ids), batch_size):
            end = start + batch_size
            self.collection.add(
                ids=ids[start:end],
                documents=documents[start:end],
                embeddings=embeddings[start:end],
                metadatas=metadatas[start:end],
            )

        record = {
            "doc_id": doc_id,
            "filename": filename,
            "size_bytes": size_bytes,
            "pages": pages,
            "chunks": len(chunks),
            "chunk_size": chunk_size,
            "chunk_overlap": chunk_overlap,
            "embedding_model": embedding_model,
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
        }

        registry = self._read_registry()
        registry[doc_id] = record
        self._write_registry(registry)

        return record

    def delete_document(self, doc_id: str) -> bool:
        registry = self._read_registry()
        if doc_id not in registry:
            return False

        self.collection.delete(where={"doc_id": doc_id})
        del registry[doc_id]
        self._write_registry(registry)
        return True

    def query(
        self,
        query_embedding: List[float],
        top_k: int = 4,
        doc_ids: Optional[List[str]] = None,
        max_distance: float = MAX_COSINE_DISTANCE,
    ) -> List[Dict[str, Any]]:
        total = self.collection.count()
        if total == 0:
            return []

        n_results = max(1, min(int(top_k), total))
        kwargs: Dict[str, Any] = {
            "query_embeddings": [query_embedding],
            "n_results": n_results,
            "include": ["documents", "metadatas", "distances"],
        }

        if doc_ids:
            cleaned_ids = [d for d in doc_ids if isinstance(d, str) and d.strip()]
            if len(cleaned_ids) == 1:
                kwargs["where"] = {"doc_id": cleaned_ids[0]}
            elif len(cleaned_ids) > 1:
                kwargs["where"] = {"doc_id": {"$in": cleaned_ids}}

        results = self.collection.query(**kwargs)

        docs = (results.get("documents") or [[]])[0]
        metas = (results.get("metadatas") or [[]])[0]
        distances = (results.get("distances") or [[]])[0]

        matches: List[Dict[str, Any]] = []
        for text, meta, distance in zip(docs, metas, distances):
            if distance is not None and distance > max_distance:
                continue
            similarity = max(0.0, min(1.0, 1.0 - float(distance))) if distance is not None else 0.0
            snippet = text[:280].strip() + ("…" if len(text) > 280 else "")
            matches.append(
                {
                    "doc_id": meta.get("doc_id"),
                    "filename": meta.get("filename", "Unknown PDF"),
                    "page": meta.get("page", 1),
                    "chunk_index": meta.get("chunk_index", 0),
                    "score": round(similarity, 3),
                    "distance": round(float(distance), 4) if distance is not None else None,
                    "text": text,
                    "snippet": snippet,
                }
            )

        return matches
