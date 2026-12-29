"""End-to-end document ingestion, serialization, deduplication, and deletion services."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.security import (
    compute_sha256,
    detect_file_type,
    ensure_within_directory,
    make_stored_filename,
    sanitize_filename,
)
from app.document_processing.chunker import chunk_pages
from app.document_processing.extractors import extract_from_file, extract_url
from app.ml.classifier import classify_document
from app.ml.embeddings import get_embedding_service
from app.ml.keywords import extract_keywords
from app.models.entities import (
    ActivityLog,
    CollectionDocument,
    Document,
    DocumentTag,
    Tag,
)
from app.schemas.schemas import CollectionRef, DocumentDetailOut, DocumentOut, TagOut
from app.services.llm_service import LLMError, LLMService, build_extractive_summary
from app.services.vector_store import get_vector_store

logger = logging.getLogger("lifevault.ingestion")


def log_activity(db: Session, action: str, description: str, document_id: int | None = None) -> None:
    """Persist an activity feed entry."""
    db.add(ActivityLog(action=action, description=description[:490], document_id=document_id))


def serialize_document(doc: Document) -> DocumentOut:
    """Convert Document ORM entity into API response schema."""
    source_rank = {"manual": 0, "llm": 1, "auto": 2}
    ordered_links = sorted(
        (link for link in doc.tag_links if link.tag is not None),
        key=lambda l: (source_rank.get(l.source, 3), -float(l.score)),
    )
    tags = [
        TagOut(
            id=link.tag.id,
            name=link.tag.name,
            source=link.source,
            score=link.score,
        )
        for link in ordered_links
    ]
    collections = [
        CollectionRef(
            id=link.collection.id,
            name=link.collection.name,
            color=link.collection.color,
        )
        for link in doc.collection_links
        if link.collection is not None
    ]
    return DocumentOut(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        source_url=doc.source_url,
        file_size=doc.file_size,
        page_count=doc.page_count,
        chunk_count=doc.chunk_count,
        summary=doc.summary,
        summary_source=doc.summary_source,
        category=doc.category,
        category_confidence=doc.category_confidence,
        upload_date=doc.upload_date,
        last_accessed_at=doc.last_accessed_at,
        access_count=doc.access_count,
        processing_status=doc.processing_status,
        error_message=doc.error_message,
        file_hash=doc.file_hash,
        duplicate_of_id=doc.duplicate_of_id,
        similarity_score=doc.similarity_score,
        is_sample=doc.is_sample,
        cluster_id=doc.cluster_id,
        cluster_label=doc.cluster_label,
        tags=tags,
        collections=collections,
    )


def serialize_document_detail(doc: Document) -> DocumentDetailOut:
    """Convert Document ORM entity into full detail schema including extracted text."""
    base = serialize_document(doc)
    return DocumentDetailOut(**base.model_dump(), extracted_text=doc.extracted_text)


def load_document_with_relations(db: Session, document_id: int) -> Document | None:
    """Load a Document eagerly with tags and collections."""
    return (
        db.query(Document)
        .populate_existing()
        .options(
            joinedload(Document.tag_links).joinedload(DocumentTag.tag),
            joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
        )
        .filter(Document.id == document_id)
        .first()
    )


def _upsert_document_tags(
    db: Session,
    doc: Document,
    tag_items: list[tuple[str, str, float]],
    replace_auto: bool = False,
) -> None:
    """Attach normalized tags to a document without duplicate links."""
    if replace_auto:
        for link in list(doc.tag_links):
            if link.source == "auto":
                db.delete(link)
        db.flush()

    existing_names = {link.tag.name.lower() for link in doc.tag_links if link.tag}
    for raw_name, source, score in tag_items:
        norm = raw_name.strip().lower()[:64]
        if not norm or norm in existing_names:
            continue
        tag = db.query(Tag).filter(Tag.name == norm).first()
        if not tag:
            tag = Tag(name=norm)
            db.add(tag)
            db.flush()
        db.add(DocumentTag(document_id=doc.id, tag_id=tag.id, source=source, score=float(score)))
        existing_names.add(norm)


def _find_semantic_duplicate(
    doc_id: int,
    doc_embedding: np.ndarray,
    near_threshold: float,
) -> tuple[int | None, float | None]:
    """Compare a new document's mean embedding against existing documents in ChromaDB."""
    vector_store = get_vector_store()
    all_vecs = vector_store.get_all_document_embeddings()
    best_id: int | None = None
    best_sim: float = 0.0

    for other_id, other_vec in all_vecs.items():
        if other_id == doc_id:
            continue
        sim = float(np.dot(doc_embedding, other_vec))
        if sim > best_sim:
            best_sim = sim
            best_id = other_id

    if best_id is not None and best_sim >= near_threshold:
        return best_id, round(best_sim, 4)
    return None, None


def _dispatch_n8n_webhook(payload: dict[str, Any]) -> None:
    """Fire-and-forget notification to optional n8n webhook without failing ingestion."""
    settings = get_settings()
    url = settings.N8N_WEBHOOK_URL.strip()
    if not url:
        return
    try:
        with httpx.Client(timeout=4.0) as client:
            client.post(url, json=payload)
    except Exception as exc:
        logger.warning("Optional n8n webhook delivery failed: %s", exc)


def _process_document_record(
    db: Session,
    doc: Document,
    pages,
    full_text: str,
    page_count: int,
    manual_tags: list[str] | None = None,
    override_category: str | None = None,
) -> Document:
    """Run Steps 5-12 of the ingestion pipeline on an already-saved Document row."""
    settings = get_settings()
    embedder = get_embedding_service()
    vector_store = get_vector_store()

    try:
        doc.processing_status = "processing"
        doc.extracted_text = full_text
        doc.page_count = max(1, page_count)
        db.commit()

        chunks = chunk_pages(
            pages=pages,
            chunk_size=settings.CHUNK_SIZE,
            chunk_overlap=settings.CHUNK_OVERLAP,
        )
        if not chunks:
            raise ValueError("No readable text content could be extracted from this resource.")

        chunk_texts = [c.text for c in chunks]
        embeddings = embedder.embed_texts(chunk_texts)
        doc_mean_vec = embedder.mean_embedding(embeddings)

        # Check semantic near-duplicate BEFORE storing this document's chunks
        dup_id, dup_sim = _find_semantic_duplicate(
            doc_id=doc.id,
            doc_embedding=doc_mean_vec,
            near_threshold=settings.NEAR_DUPLICATE_THRESHOLD,
        )
        if dup_id is not None:
            doc.duplicate_of_id = dup_id
            doc.similarity_score = dup_sim

        metadatas = [
            {
                "document_id": int(doc.id),
                "filename": doc.filename,
                "file_type": doc.file_type,
                "category": doc.category,
                "page_number": int(c.page_number),
                "chunk_index": int(c.chunk_index),
                "upload_date": doc.upload_date.isoformat(),
                "is_sample": bool(doc.is_sample),
            }
            for c in chunks
        ]

        # ML Categorization
        if override_category:
            doc.category = override_category
            doc.category_confidence = 1.0
        else:
            cat, conf = classify_document(full_text, doc_embedding=doc_mean_vec, filename=doc.filename)
            doc.category = cat
            doc.category_confidence = conf

        for m in metadatas:
            m["category"] = doc.category

        # Store embeddings in persistent ChromaDB
        vector_store.delete_document_chunks(doc.id)
        vector_store.add_document_chunks(
            document_id=doc.id,
            texts=chunk_texts,
            embeddings=embeddings,
            metadatas=metadatas,
        )
        doc.chunk_count = len(chunks)

        # Extract ML Keywords + Optional LLM Summary & Tags
        ml_keywords = extract_keywords(full_text, doc_embedding=doc_mean_vec, top_n=5)
        tag_items: list[tuple[str, str, float]] = [(kw, "auto", score) for kw, score in ml_keywords]

        if settings.is_llm_configured:
            try:
                llm = LLMService(settings)
                summary, llm_tags = llm.summarize_document(doc.filename, full_text)
                if summary:
                    doc.summary = summary
                    doc.summary_source = "llm"
                for lt in llm_tags:
                    tag_items.append((lt, "llm", 0.95))
            except LLMError as exc:
                logger.warning("LLM enrichment skipped for doc %s: %s", doc.id, exc)
                doc.summary = build_extractive_summary(full_text)
                doc.summary_source = "extractive"
        else:
            doc.summary = build_extractive_summary(full_text)
            doc.summary_source = "extractive"

        if manual_tags:
            for mt in manual_tags:
                tag_items.append((mt, "manual", 1.0))

        _upsert_document_tags(db, doc, tag_items, replace_auto=True)

        doc.processing_status = "indexed"
        doc.error_message = None
        log_activity(
            db,
            action="upload" if not doc.source_url else "url_ingest",
            description=f"Indexed '{doc.filename}' ({doc.chunk_count} chunks, category: {doc.category})",
            document_id=doc.id,
        )
        db.commit()

        _dispatch_n8n_webhook(
            {
                "event": "document.indexed",
                "document_id": doc.id,
                "filename": doc.filename,
                "category": doc.category,
                "chunk_count": doc.chunk_count,
            }
        )
    except Exception as exc:
        logger.exception("Document ingestion failed for id=%s", doc.id)
        vector_store.delete_document_chunks(doc.id)
        doc.processing_status = "failed"
        doc.error_message = str(exc)[:500]
        db.commit()

    return load_document_with_relations(db, doc.id) or doc


def ingest_uploaded_file(
    db: Session,
    original_filename: str,
    raw_bytes: bytes,
    is_sample: bool = False,
) -> tuple[Document, bool, str | None, str | None]:
    """Validate, persist, extract, embed, and index an uploaded file."""
    settings = get_settings()
    safe_name = sanitize_filename(original_filename)
    file_type = detect_file_type(safe_name)
    if not file_type:
        raise ValueError(
            "Unsupported file format. Supported formats: PDF, DOCX, TXT, MD, CSV, JSON, PNG, JPG, WEBP."
        )

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw_bytes) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(raw_bytes) > max_bytes:
        raise ValueError(f"File exceeds maximum size limit of {settings.MAX_UPLOAD_SIZE_MB} MB.")

    file_hash = compute_sha256(raw_bytes)
    existing = (
        db.query(Document)
        .filter(Document.file_hash == file_hash, Document.processing_status == "indexed")
        .first()
    )
    if existing:
        loaded = load_document_with_relations(db, existing.id) or existing
        return loaded, True, "exact", existing.filename

    stored_name = make_stored_filename(safe_name)
    target_path = ensure_within_directory(settings.upload_path, settings.upload_path / stored_name)
    target_path.write_bytes(raw_bytes)

    doc = Document(
        filename=safe_name,
        stored_filename=stored_name,
        file_type=file_type,
        file_path=str(target_path),
        file_size=len(raw_bytes),
        processing_status="uploaded",
        file_hash=file_hash,
        is_sample=is_sample,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    try:
        extracted = extract_from_file(target_path, file_type)
    except Exception as exc:
        doc.processing_status = "failed"
        doc.error_message = str(exc)[:500]
        db.commit()
        loaded = load_document_with_relations(db, doc.id) or doc
        return loaded, False, None, None

    processed = _process_document_record(
        db=db,
        doc=doc,
        pages=extracted.pages,
        full_text=extracted.full_text,
        page_count=extracted.page_count,
    )
    dup_type = "near" if processed.duplicate_of_id else None
    dup_name = None
    if processed.duplicate_of_id:
        ref = db.query(Document).filter(Document.id == processed.duplicate_of_id).first()
        dup_name = ref.filename if ref else None
    return processed, bool(processed.duplicate_of_id), dup_type, dup_name


def ingest_website_url(db: Session, url: str, custom_title: str | None = None) -> tuple[Document, bool, str | None]:
    """Fetch a public website article, archive extracted snapshot, and index it."""
    settings = get_settings()
    extracted = extract_url(url)
    if not extracted.full_text:
        raise ValueError("No readable text content found at the provided URL.")

    raw_bytes = extracted.full_text.encode("utf-8")
    file_hash = compute_sha256(raw_bytes)
    existing = (
        db.query(Document)
        .filter(Document.file_hash == file_hash, Document.processing_status == "indexed")
        .first()
    )
    if existing:
        loaded = load_document_with_relations(db, existing.id) or existing
        return loaded, True, existing.filename

    display_title = sanitize_filename((custom_title or extracted.title or "web_article") + ".txt")
    stored_name = make_stored_filename(display_title)
    target_path = ensure_within_directory(settings.upload_path, settings.upload_path / stored_name)
    target_path.write_bytes(raw_bytes)

    doc = Document(
        filename=display_title,
        stored_filename=stored_name,
        file_type="url",
        file_path=str(target_path),
        source_url=extracted.metadata.get("url") or url,
        file_size=len(raw_bytes),
        processing_status="uploaded",
        file_hash=file_hash,
        is_sample=False,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    processed = _process_document_record(
        db=db,
        doc=doc,
        pages=extracted.pages,
        full_text=extracted.full_text,
        page_count=extracted.page_count,
    )
    return processed, False, None


def create_quick_note(
    db: Session,
    title: str,
    content: str,
    category: str | None = None,
    tags: list[str] | None = None,
) -> Document:
    """Save a user-authored Markdown/text note into the vault and index it."""
    settings = get_settings()
    safe_title = sanitize_filename(title if title.endswith((".md", ".txt")) else f"{title}.md")
    raw_bytes = content.encode("utf-8")
    file_hash = compute_sha256(raw_bytes)

    stored_name = make_stored_filename(safe_title)
    target_path = ensure_within_directory(settings.upload_path, settings.upload_path / stored_name)
    target_path.write_bytes(raw_bytes)

    from app.document_processing.extractors import extract_text_file

    extracted = extract_text_file(target_path)
    doc = Document(
        filename=safe_title,
        stored_filename=stored_name,
        file_type="md",
        file_path=str(target_path),
        file_size=len(raw_bytes),
        processing_status="uploaded",
        file_hash=file_hash,
        is_sample=False,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    return _process_document_record(
        db=db,
        doc=doc,
        pages=extracted.pages,
        full_text=extracted.full_text,
        page_count=extracted.page_count,
        manual_tags=tags,
        override_category=category,
    )


def reprocess_document(db: Session, doc: Document) -> Document:
    """Re-run extraction and indexing on an existing stored document."""
    file_path = Path(doc.file_path)
    if not file_path.exists():
        raise FileNotFoundError("Original stored file is no longer present on disk.")

    extract_type = "txt" if doc.file_type == "url" else doc.file_type
    extracted = extract_from_file(file_path, extract_type)
    return _process_document_record(
        db=db,
        doc=doc,
        pages=extracted.pages,
        full_text=extracted.full_text,
        page_count=extracted.page_count,
    )


def delete_document_completely(db: Session, doc: Document) -> None:
    """Remove document vectors from ChromaDB, file from disk, and record from SQLite."""
    vector_store = get_vector_store()
    vector_store.delete_document_chunks(doc.id)

    try:
        path = Path(doc.file_path)
        if path.exists() and path.is_file():
            path.unlink()
    except OSError as exc:
        logger.warning("Could not delete file %s: %s", doc.file_path, exc)

    filename = doc.filename
    doc_id = doc.id
    db.delete(doc)
    log_activity(db, action="delete", description=f"Deleted '{filename}' and removed indexed vectors", document_id=doc_id)
    db.commit()
