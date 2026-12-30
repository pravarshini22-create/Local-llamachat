"""Recursive character text splitter that preserves PDF page numbers."""

from dataclasses import dataclass
from typing import List, Sequence

from .config import DEFAULT_CHUNK_OVERLAP, DEFAULT_CHUNK_SIZE
from .pdf_processor import PageText

DEFAULT_SEPARATORS = ("\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " ", "")


@dataclass
class TextChunk:
    text: str
    page: int
    chunk_index: int


def _split_recursive(text: str, chunk_size: int, separators: Sequence[str]) -> List[str]:
    """Split text into pieces no larger than chunk_size using ordered separators."""
    text = text.strip()
    if not text:
        return []
    if len(text) <= chunk_size:
        return [text]

    separator = separators[0] if separators else ""
    next_separators = separators[1:] if len(separators) > 1 else ("",)

    # Base case: hard character slice when no separator works
    if separator == "":
        return [text[i : i + chunk_size].strip() for i in range(0, len(text), chunk_size) if text[i : i + chunk_size].strip()]

    if separator not in text:
        return _split_recursive(text, chunk_size, next_separators)

    parts = text.split(separator)
    pieces: List[str] = []
    current = ""

    for part in parts:
        cleaned = part.strip()
        if not cleaned:
            continue

        candidate = f"{current}{separator}{cleaned}" if current else cleaned
        if len(candidate) <= chunk_size:
            current = candidate
        else:
            if current:
                pieces.append(current)
            if len(cleaned) <= chunk_size:
                current = cleaned
            else:
                pieces.extend(_split_recursive(cleaned, chunk_size, next_separators))
                current = ""

    if current:
        pieces.append(current)

    return pieces


def _apply_overlap(pieces: List[str], chunk_size: int, chunk_overlap: int) -> List[str]:
    """Add trailing character overlap from the previous chunk for context continuity."""
    if chunk_overlap <= 0 or len(pieces) <= 1:
        return pieces

    overlapped: List[str] = [pieces[0]]
    for prev, curr in zip(pieces, pieces[1:]):
        tail = prev[-chunk_overlap:].lstrip()
        # Avoid cutting the first word awkwardly when overlap starts mid-word
        if tail and len(prev) > chunk_overlap and " " in tail:
            tail = tail.split(" ", 1)[1].lstrip()

        combined = f"{tail} {curr}".strip() if tail else curr
        if len(combined) > chunk_size + chunk_overlap:
            combined = combined[-(chunk_size + chunk_overlap) :].lstrip()
        overlapped.append(combined)

    return overlapped


def chunk_pages(
    pages: List[PageText],
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> List[TextChunk]:
    """Split extracted pages into overlapping chunks while keeping exact page references."""
    safe_size = max(200, min(4000, int(chunk_size)))
    safe_overlap = max(0, min(safe_size // 2, int(chunk_overlap)))

    chunks: List[TextChunk] = []
    chunk_index = 0

    for page_obj in pages:
        raw_pieces = _split_recursive(page_obj.text, safe_size, DEFAULT_SEPARATORS)
        final_pieces = _apply_overlap(raw_pieces, safe_size, safe_overlap)

        for piece in final_pieces:
            cleaned = piece.strip()
            if not cleaned:
                continue
            chunks.append(
                TextChunk(
                    text=cleaned,
                    page=page_obj.page,
                    chunk_index=chunk_index,
                )
            )
            chunk_index += 1

    return chunks
