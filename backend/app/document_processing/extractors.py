"""Document text extractors for PDF, DOCX, TXT/MD, Images (OCR), and Web URLs."""

from __future__ import annotations

import shutil
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf
import httpx
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from PIL import Image

from app.core.security import validate_public_url
from app.document_processing.chunker import PageText, clean_text

try:
    import pytesseract
except ImportError:  # pragma: no cover
    pytesseract = None


@dataclass(slots=True)
class ExtractedDocument:
    """Normalized result returned by any document extractor."""

    pages: list[PageText]
    full_text: str
    page_count: int
    title: str | None = None
    metadata: dict[str, str] = field(default_factory=dict)


def is_ocr_available() -> bool:
    """Return True when pytesseract and system tesseract binary are available."""
    return pytesseract is not None and shutil.which("tesseract") is not None


def _ocr_pil_image(image: Image.Image) -> str:
    """Run Tesseract OCR on a PIL Image if available."""
    if not is_ocr_available():
        return ""
    return pytesseract.image_to_string(image) or ""


def extract_pdf(file_path: Path) -> ExtractedDocument:
    """Extract per-page text from PDF with automatic OCR fallback on scanned pages."""
    pages: list[PageText] = []
    ocr_pages = 0

    with pymupdf.open(file_path) as doc:
        title = (doc.metadata or {}).get("title") or None
        total_pages = len(doc)
        for idx, page in enumerate(doc, start=1):
            raw_text = page.get_text("text") or ""
            cleaned = clean_text(raw_text)
            if len(cleaned) < 25 and is_ocr_available():
                pix = page.get_pixmap(dpi=200)
                mode = "RGBA" if pix.alpha else "RGB"
                img = Image.frombytes(mode, [pix.width, pix.height], pix.samples)
                ocr_text = clean_text(_ocr_pil_image(img))
                if len(ocr_text) > len(cleaned):
                    cleaned = ocr_text
                    ocr_pages += 1
            if cleaned:
                pages.append(PageText(page_number=idx, text=cleaned))

    full_text = "\n\n".join(f"[Page {p.page_number}]\n{p.text}" for p in pages)
    return ExtractedDocument(
        pages=pages,
        full_text=full_text,
        page_count=max(1, total_pages if pages else 1),
        title=title.strip() if isinstance(title, str) and title.strip() else None,
        metadata={"ocr_pages": str(ocr_pages)},
    )


def extract_docx(file_path: Path) -> ExtractedDocument:
    """Extract paragraphs and table cells from DOCX grouped into logical sections."""
    doc = DocxDocument(str(file_path))
    blocks: list[str] = []

    for para in doc.paragraphs:
        text = para.text.strip()
        if text:
            blocks.append(text)

    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                blocks.append(" | ".join(cells))

    # Group blocks into ~2500-character logical pages for section citations
    pages: list[PageText] = []
    current_buf: list[str] = []
    current_len = 0
    page_num = 1

    for block in blocks:
        current_buf.append(block)
        current_len += len(block)
        if current_len >= 2500:
            pages.append(PageText(page_number=page_num, text=clean_text("\n\n".join(current_buf))))
            current_buf = []
            current_len = 0
            page_num += 1

    if current_buf:
        pages.append(PageText(page_number=page_num, text=clean_text("\n\n".join(current_buf))))

    full_text = "\n\n".join(p.text for p in pages)
    return ExtractedDocument(
        pages=pages,
        full_text=full_text,
        page_count=max(1, len(pages)),
        title=doc.core_properties.title or None,
    )


def extract_text_file(file_path: Path) -> ExtractedDocument:
    """Extract plain text, Markdown, CSV, or JSON safely with encoding fallback."""
    raw_bytes = file_path.read_bytes()
    decoded: str | None = None
    for encoding in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            decoded = raw_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if decoded is None:
        decoded = raw_bytes.decode("utf-8", errors="replace")

    cleaned = clean_text(decoded)
    pages: list[PageText] = []
    if cleaned:
        # Split long plain text into ~3000 char sections
        step = 3000
        idx = 0
        page_num = 1
        while idx < len(cleaned):
            end = min(len(cleaned), idx + step)
            if end < len(cleaned):
                split = cleaned.rfind("\n\n", idx, end)
                if split > idx + 500:
                    end = split
            part = cleaned[idx:end].strip()
            if part:
                pages.append(PageText(page_number=page_num, text=part))
                page_num += 1
            idx = end

    return ExtractedDocument(
        pages=pages,
        full_text=cleaned,
        page_count=max(1, len(pages)),
    )


def extract_image(file_path: Path) -> ExtractedDocument:
    """Extract text from an image screenshot using Tesseract OCR."""
    if not is_ocr_available():
        raise RuntimeError(
            "Image OCR requires Tesseract OCR installed on the host system (tesseract + pytesseract)."
        )
    with Image.open(file_path) as img:
        text = clean_text(_ocr_pil_image(img))
    pages = [PageText(page_number=1, text=text)] if text else []
    return ExtractedDocument(
        pages=pages,
        full_text=text,
        page_count=1,
        metadata={"ocr": "tesseract"},
    )


def extract_from_file(file_path: Path, file_type: str) -> ExtractedDocument:
    """Dispatch extraction by canonical file_type."""
    if file_type == "pdf":
        return extract_pdf(file_path)
    if file_type == "docx":
        return extract_docx(file_path)
    if file_type in {"txt", "md"}:
        return extract_text_file(file_path)
    if file_type == "image":
        return extract_image(file_path)
    raise ValueError(f"Unsupported file type: {file_type}")


def extract_url(url: str, timeout_seconds: int = 20) -> ExtractedDocument:
    """Fetch a public webpage safely and extract clean readable article text."""
    safe_url = validate_public_url(url)
    headers = {
        "User-Agent": "LifeVaultKnowledgeBot/1.0 (+https://localhost/lifevault)",
        "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9",
    }

    with httpx.Client(timeout=timeout_seconds, follow_redirects=True, max_redirects=3) as client:
        response = client.get(safe_url, headers=headers)
        response.raise_for_status()
        # Re-validate final URL after redirects
        validate_public_url(str(response.url))
        content_type = response.headers.get("content-type", "").lower()
        if "text/html" not in content_type and "text/plain" not in content_type and "application/xhtml" not in content_type:
            raise ValueError(f"URL returned unsupported content type: {content_type}")
        raw_html = response.text[:1_500_000]

    if "text/plain" in content_type:
        cleaned = clean_text(raw_html)
        pages = [PageText(page_number=1, text=cleaned)] if cleaned else []
        return ExtractedDocument(pages=pages, full_text=cleaned, page_count=1, metadata={"url": safe_url})

    soup = BeautifulSoup(raw_html, "html.parser")
    title = soup.title.string.strip() if soup.title and soup.title.string else None

    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "aside"]):
        tag.decompose()

    main_container = soup.find("article") or soup.find("main") or soup.body or soup
    paragraphs: list[str] = []
    for elem in main_container.find_all(["h1", "h2", "h3", "p", "li", "pre", "blockquote"]):
        txt = elem.get_text(" ", strip=True)
        if txt and len(txt) > 1:
            paragraphs.append(txt)

    if not paragraphs:
        paragraphs = [main_container.get_text("\n", strip=True)]

    cleaned = clean_text("\n\n".join(paragraphs))
    pages: list[PageText] = []
    if cleaned:
        step = 3000
        idx = 0
        page_num = 1
        while idx < len(cleaned):
            end = min(len(cleaned), idx + step)
            part = cleaned[idx:end].strip()
            if part:
                pages.append(PageText(page_number=page_num, text=part))
                page_num += 1
            idx = end

    return ExtractedDocument(
        pages=pages,
        full_text=cleaned,
        page_count=max(1, len(pages)),
        title=title,
        metadata={"url": str(response.url)},
    )
