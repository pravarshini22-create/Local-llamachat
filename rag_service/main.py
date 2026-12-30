"""FastAPI backend for local PDF ingestion, chunking, Ollama embeddings, and ChromaDB RAG."""

from typing import List, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .chunker import chunk_pages
from .config import (
    DEFAULT_CHUNK_OVERLAP,
    DEFAULT_CHUNK_SIZE,
    MAX_COSINE_DISTANCE,
    MAX_PDF_MB,
    UPLOADS_DIR,
)
from .embeddings import (
    EmbeddingError,
    EmbeddingModelUnavailableError,
    embed_texts,
    resolve_embedding_model,
)
from .pdf_processor import PDFProcessingError, extract_pages, sanitize_filename
from .vector_store import VectorStore

app = FastAPI(title="Local Llama RAG Service", version="1.0.0")

# Allow only local origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

store = VectorStore()


class QueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    top_k: int = Field(default=4, ge=1, le=12)
    doc_ids: Optional[List[str]] = None
    max_distance: float = Field(default=MAX_COSINE_DISTANCE, ge=0.0, le=2.0)


@app.get("/health")
async def health():
    ollama_connected, embed_model, available_embed_models, embed_error = await resolve_embedding_model()
    stats = store.get_stats()
    return {
        "status": "ok",
        "ollama_connected": ollama_connected,
        "embedding_ready": bool(embed_model),
        "embedding_model": embed_model,
        "available_embedding_models": available_embed_models,
        "embedding_error": embed_error,
        "max_pdf_mb": MAX_PDF_MB,
        "default_chunk_size": DEFAULT_CHUNK_SIZE,
        "default_chunk_overlap": DEFAULT_CHUNK_OVERLAP,
        "documents": stats["documents"],
        "chunks": stats["chunks"],
    }


@app.get("/documents")
async def list_documents():
    stats = store.get_stats()
    return {
        "documents": store.list_documents(),
        "total_documents": stats["documents"],
        "total_chunks": stats["chunks"],
    }


@app.post("/documents/upload")
async def upload_documents(
    files: List[UploadFile] = File(...),
    chunk_size: int = Form(DEFAULT_CHUNK_SIZE),
    chunk_overlap: int = Form(DEFAULT_CHUNK_OVERLAP),
):
    if not files:
        raise HTTPException(status_code=400, detail="Please select at least one PDF file.")

    # Verify embedding model availability BEFORE processing/storing documents
    ollama_connected, embed_model, _, embed_error = await resolve_embedding_model()
    if not ollama_connected:
        raise HTTPException(status_code=503, detail=embed_error or "Ollama is not running.")
    if not embed_model:
        raise HTTPException(
            status_code=422,
            detail=embed_error or 'No Ollama embedding model installed. Run "ollama pull nomic-embed-text".',
        )

    uploaded_records = []
    errors = []

    for upload in files:
        filename = sanitize_filename(upload.filename or "document.pdf")
        try:
            content = await upload.read()
            pages = extract_pages(filename, content)
            chunks = chunk_pages(pages, chunk_size=chunk_size, chunk_overlap=chunk_overlap)

            if not chunks:
                raise PDFProcessingError(f'No readable text chunks could be created from "{filename}".')

            used_model, embeddings = await embed_texts([c.text for c in chunks], model=embed_model)

            record = store.add_document(
                filename=filename,
                size_bytes=len(content),
                pages=len(pages),
                chunks=chunks,
                embeddings=embeddings,
                embedding_model=used_model,
                chunk_size=max(200, min(4000, int(chunk_size))),
                chunk_overlap=max(0, min(max(200, min(4000, int(chunk_size))) // 2, int(chunk_overlap))),
            )

            # Save a local copy under rag_data/uploads for reference
            try:
                (UPLOADS_DIR / f"{record['doc_id']}.pdf").write_bytes(content)
            except Exception:
                pass

            uploaded_records.append(record)
        except PDFProcessingError as exc:
            errors.append({"filename": filename, "error": str(exc)})
        except EmbeddingModelUnavailableError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except EmbeddingError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        finally:
            await upload.close()

    if not uploaded_records and errors:
        raise HTTPException(status_code=400, detail=errors[0]["error"])

    stats = store.get_stats()
    return {
        "uploaded": uploaded_records,
        "errors": errors,
        "total_documents": stats["documents"],
        "total_chunks": stats["chunks"],
    }


@app.delete("/documents/{doc_id}")
async def delete_document(doc_id: str):
    removed = store.delete_document(doc_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Document not found.")

    pdf_path = UPLOADS_DIR / f"{doc_id}.pdf"
    if pdf_path.exists():
        try:
            pdf_path.unlink()
        except Exception:
            pass

    stats = store.get_stats()
    return {
        "deleted": doc_id,
        "total_documents": stats["documents"],
        "total_chunks": stats["chunks"],
    }


@app.post("/query")
async def query_documents(req: QueryRequest):
    stats = store.get_stats()
    if stats["chunks"] == 0:
        return {"matches": [], "embedding_model": None, "total_chunks": 0}

    ollama_connected, embed_model, _, embed_error = await resolve_embedding_model()
    if not ollama_connected:
        raise HTTPException(status_code=503, detail=embed_error or "Ollama is not running.")
    if not embed_model:
        raise HTTPException(status_code=422, detail=embed_error or "No embedding model installed.")

    try:
        used_model, embeddings = await embed_texts([req.question.strip()], model=embed_model)
        matches = store.query(
            query_embedding=embeddings[0],
            top_k=req.top_k,
            doc_ids=req.doc_ids,
            max_distance=req.max_distance,
        )
    except EmbeddingModelUnavailableError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except EmbeddingError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {
        "matches": matches,
        "embedding_model": used_model,
        "total_chunks": stats["chunks"],
    }
