"""Safe PDF validation and page-by-page text extraction using pypdf."""

from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import List

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .config import MAX_PDF_BYTES, MAX_PDF_MB, MAX_PDF_PAGES


class PDFProcessingError(ValueError):
    """Raised when an uploaded file cannot be safely validated or extracted."""


@dataclass
class PageText:
    page: int  # 1-indexed page number
    text: str


def sanitize_filename(raw_name: str) -> str:
    """Return a clean basename safe for display and local metadata."""
    name = Path(raw_name or "document.pdf").name.strip()
    return name or "document.pdf"


def validate_pdf_bytes(filename: str, content: bytes) -> None:
    """Validate extension, size limit, and PDF magic header."""
    clean_name = sanitize_filename(filename)
    if not clean_name.lower().endswith(".pdf"):
        raise PDFProcessingError(f'"{clean_name}" is not a PDF file. Only .pdf uploads are supported.')

    if not content:
        raise PDFProcessingError(f'"{clean_name}" is empty.')

    if len(content) > MAX_PDF_BYTES:
        raise PDFProcessingError(
            f'"{clean_name}" exceeds the {MAX_PDF_MB} MB upload limit.'
        )

    # Every valid PDF starts with %PDF- (allow brief leading whitespace just in case)
    if not content[:1024].lstrip().startswith(b"%PDF-"):
        raise PDFProcessingError(f'"{clean_name}" does not appear to be a valid PDF document.')


def extract_pages(filename: str, content: bytes) -> List[PageText]:
    """Extract normalized text per page from validated PDF bytes."""
    validate_pdf_bytes(filename, content)
    clean_name = sanitize_filename(filename)

    try:
        reader = PdfReader(BytesIO(content))
    except PdfReadError as exc:
        raise PDFProcessingError(f'Could not read "{clean_name}": corrupt or unsupported PDF.') from exc
    except Exception as exc:
        raise PDFProcessingError(f'Failed to open "{clean_name}".') from exc

    if reader.is_encrypted:
        raise PDFProcessingError(
            f'"{clean_name}" is password-protected. Please upload an unlocked PDF.'
        )

    total_pages = len(reader.pages)
    if total_pages == 0:
        raise PDFProcessingError(f'"{clean_name}" has no pages.')

    if total_pages > MAX_PDF_PAGES:
        raise PDFProcessingError(
            f'"{clean_name}" has {total_pages} pages, exceeding the {MAX_PDF_PAGES}-page limit.'
        )

    pages: List[PageText] = []
    for idx, page in enumerate(reader.pages, start=1):
        try:
            raw_text = page.extract_text() or ""
        except Exception:
            raw_text = ""

        # Normalize whitespace while keeping paragraph breaks for recursive splitting
        lines = [line.strip() for line in raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
        normalized = "\n".join(lines).strip()
        if normalized:
            pages.append(PageText(page=idx, text=normalized))

    if not pages:
        raise PDFProcessingError(
            f'No selectable text found in "{clean_name}". Scanned image-only PDFs are not supported without OCR.'
        )

    return pages
