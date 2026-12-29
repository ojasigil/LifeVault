"""Text cleaning and boundary-aware chunking utilities preserving page provenance."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


@dataclass(slots=True)
class PageText:
    """Extracted text for a single page or logical section."""

    page_number: int
    text: str


@dataclass(slots=True)
class TextChunk:
    """Chunk ready for embedding and vector storage."""

    chunk_index: int
    page_number: int
    text: str
    char_count: int


_MULTI_SPACE_RE = re.compile(r"[ \t\f\v]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(raw_text: str) -> str:
    """Normalize unicode, strip control chars, and collapse noisy whitespace."""
    if not raw_text:
        return ""
    text = unicodedata.normalize("NFKC", raw_text)
    text = _CONTROL_CHAR_RE.sub("", text)
    lines = [_MULTI_SPACE_RE.sub(" ", line).strip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    joined = "\n".join(lines)
    joined = _MULTI_NEWLINE_RE.sub("\n\n", joined)
    return joined.strip()


def _find_split_point(text: str, target_end: int, min_start: int) -> int:
    """Find a clean boundary (paragraph, sentence, or space) near target_end."""
    window_start = max(min_start + 50, target_end - 180)
    segment = text[window_start:target_end]
    for separator in ("\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " "):
        idx = segment.rfind(separator)
        if idx != -1:
            return window_start + idx + len(separator)
    return target_end


def chunk_pages(
    pages: list[PageText],
    chunk_size: int = 800,
    chunk_overlap: int = 150,
) -> list[TextChunk]:
    """Split cleaned pages into overlapping chunks while tracking page numbers."""
    chunks: list[TextChunk] = []
    chunk_idx = 0
    effective_overlap = min(chunk_overlap, max(0, chunk_size // 2))

    for page in pages:
        cleaned = clean_text(page.text)
        if not cleaned:
            continue

        start = 0
        length = len(cleaned)
        while start < length:
            end = min(length, start + chunk_size)
            if end < length:
                end = _find_split_point(cleaned, end, start)
                if end <= start:
                    end = min(length, start + chunk_size)

            piece = cleaned[start:end].strip()
            if piece:
                chunks.append(
                    TextChunk(
                        chunk_index=chunk_idx,
                        page_number=page.page_number,
                        text=piece,
                        char_count=len(piece),
                    )
                )
                chunk_idx += 1

            if end >= length:
                break
            next_start = max(start + 1, end - effective_overlap)
            start = next_start

    return chunks
