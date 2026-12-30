"""Ollama embedding client with automatic installed-model detection (never auto-pulls)."""

from typing import List, Optional, Tuple

import httpx

from .config import EMBEDDING_MODEL, OLLAMA_BASE_URL

# Known dedicated Ollama embedding model prefixes for fallback detection
# if Ollama omits the "capabilities" field on older model manifests.
KNOWN_EMBED_PREFIXES = (
    "nomic-embed-text",
    "mxbai-embed-large",
    "all-minilm",
    "bge-m3",
    "bge-large",
    "snowflake-arctic-embed",
    "embeddinggemma",
    "qwen3-embedding",
)


class EmbeddingError(RuntimeError):
    """Raised when Ollama cannot provide embeddings."""


class EmbeddingModelUnavailableError(EmbeddingError):
    """Raised when no embedding-capable model is installed locally in Ollama."""


async def list_installed_embedding_models() -> Tuple[bool, List[str]]:
    """Inspect Ollama /api/tags and return (ollama_connected, embedding_model_names)."""
    url = f"{OLLAMA_BASE_URL}/api/tags"
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            data = resp.json()
    except Exception:
        return False, []

    models = data.get("models") or []
    embed_models: List[str] = []

    for m in models:
        name = str(m.get("name") or "").strip()
        if not name:
            continue
        capabilities = [str(c).lower() for c in (m.get("capabilities") or [])]
        if "embedding" in capabilities:
            embed_models.append(name)
            continue
        base = name.lower().split(":", 1)[0]
        if any(base.startswith(prefix) for prefix in KNOWN_EMBED_PREFIXES):
            embed_models.append(name)

    return True, embed_models


async def resolve_embedding_model() -> Tuple[bool, Optional[str], List[str], Optional[str]]:
    """
    Determine which installed Ollama embedding model to use.
    Returns (ollama_connected, selected_model, available_embed_models, error_message).
    """
    connected, available = await list_installed_embedding_models()
    if not connected:
        return (
            False,
            None,
            [],
            "Could not connect to Ollama. Make sure Ollama is running locally.",
        )

    if EMBEDDING_MODEL:
        if EMBEDDING_MODEL in available or any(
            m.split(":", 1)[0] == EMBEDDING_MODEL.split(":", 1)[0] for m in available
        ):
            return True, EMBEDDING_MODEL, available, None
        return (
            True,
            None,
            available,
            f'Configured embedding model "{EMBEDDING_MODEL}" is not installed or does not support embeddings. '
            f'Run "ollama pull {EMBEDDING_MODEL}" to enable PDF indexing.',
        )

    if available:
        return True, available[0], available, None

    return (
        True,
        None,
        [],
        "No Ollama embedding model is installed. Your current chat model (llama3.2:1b) does not support embeddings. "
        'Run "ollama pull nomic-embed-text" to enable PDF indexing and RAG.',
    )


async def embed_texts(texts: List[str], model: Optional[str] = None) -> Tuple[str, List[List[float]]]:
    """Generate embeddings for a batch of texts using Ollama's /api/embed endpoint."""
    if not texts:
        return "", []

    selected_model = model
    if not selected_model:
        connected, resolved, _, error_msg = await resolve_embedding_model()
        if not connected or not resolved:
            raise EmbeddingModelUnavailableError(error_msg or "No embedding model available.")
        selected_model = resolved

    url = f"{OLLAMA_BASE_URL}/api/embed"
    batch_size = 32
    all_embeddings: List[List[float]] = []

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            for start in range(0, len(texts), batch_size):
                batch = texts[start : start + batch_size]
                resp = await client.post(
                    url,
                    json={"model": selected_model, "input": batch},
                )
                if resp.status_code != 200:
                    detail = ""
                    try:
                        detail = str(resp.json().get("error") or "")
                    except Exception:
                        detail = resp.text[:240]
                    if "does not support embeddings" in detail.lower() or resp.status_code == 404:
                        raise EmbeddingModelUnavailableError(
                            f'Model "{selected_model}" cannot generate embeddings. '
                            'Run "ollama pull nomic-embed-text" and try again.'
                        )
                    raise EmbeddingError(f"Ollama embedding error ({resp.status_code}): {detail}")

                payload = resp.json()
                embeddings = payload.get("embeddings")
                if not isinstance(embeddings, list) or len(embeddings) != len(batch):
                    raise EmbeddingError("Ollama returned an unexpected embeddings response.")
                all_embeddings.extend(embeddings)
    except (EmbeddingError, EmbeddingModelUnavailableError):
        raise
    except httpx.ConnectError as exc:
        raise EmbeddingError(
            "Could not connect to Ollama. Make sure Ollama is running locally."
        ) from exc
    except Exception as exc:
        raise EmbeddingError(f"Failed to generate embeddings: {exc}") from exc

    return selected_model, all_embeddings
