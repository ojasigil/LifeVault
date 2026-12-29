"""Document management API endpoints: upload, URL ingest, quick notes, inspection, deletion."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import asc, desc
from sqlalchemy.orm import Session, joinedload

from app.core.config import SUPPORTED_CATEGORIES, get_settings
from app.core.security import detect_file_type, ensure_within_directory, sanitize_filename
from app.database.session import get_db
from app.ml.similarity import compute_similar_documents
from app.models.entities import CollectionDocument, Document, DocumentTag, Tag
from app.schemas.schemas import (
    DocumentCategoryUpdateRequest,
    DocumentDetailOut,
    DocumentOut,
    DocumentTagUpdateRequest,
    DocumentUploadResponse,
    NoteCreateRequest,
    SimilarDocumentOut,
    UrlIngestRequest,
)
from app.services.ingestion import (
    create_quick_note,
    delete_document_completely,
    ingest_uploaded_file,
    ingest_website_url,
    load_document_with_relations,
    reprocess_document,
    serialize_document,
    serialize_document_detail,
)
from app.services.llm_service import LLMError, LLMService, build_extractive_summary
from app.services.vector_store import get_vector_store

router = APIRouter(prefix="/api/documents", tags=["Documents"])


@router.post("/upload", response_model=DocumentUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> DocumentUploadResponse:
    """Upload and index a single document (PDF, DOCX, TXT, MD, CSV, JSON, or Image)."""
    raw_bytes = await file.read()
    try:
        doc, is_dup, dup_type, dup_name = ingest_uploaded_file(
            db=db,
            original_filename=file.filename or "untitled.txt",
            raw_bytes=raw_bytes,
            is_sample=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return DocumentUploadResponse(
        document=serialize_document(doc),
        duplicate_detected=is_dup,
        duplicate_type=dup_type,
        duplicate_of_filename=dup_name,
    )


@router.post("/upload-batch", response_model=list[DocumentUploadResponse], status_code=status.HTTP_201_CREATED)
async def upload_documents_batch(
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
) -> list[DocumentUploadResponse]:
    """Validate all files upfront, then upload and index multiple documents cleanly."""
    max_bytes = get_settings().MAX_UPLOAD_SIZE_MB * 1024 * 1024
    staged: list[tuple[str, bytes]] = []
    for file in files:
        fname = sanitize_filename(file.filename or "untitled.txt")
        if not detect_file_type(fname):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{file.filename}: Unsupported file format.",
            )
        raw_bytes = await file.read()
        if len(raw_bytes) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{file.filename}: Uploaded file is empty.",
            )
        if len(raw_bytes) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{file.filename}: Exceeds size limit.",
            )
        staged.append((file.filename or fname, raw_bytes))

    results: list[DocumentUploadResponse] = []
    for orig_name, raw_bytes in staged:
        try:
            doc, is_dup, dup_type, dup_name = ingest_uploaded_file(
                db=db,
                original_filename=orig_name,
                raw_bytes=raw_bytes,
                is_sample=False,
            )
            results.append(
                DocumentUploadResponse(
                    document=serialize_document(doc),
                    duplicate_detected=is_dup,
                    duplicate_type=dup_type,
                    duplicate_of_filename=dup_name,
                )
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"{orig_name}: {exc}") from exc
    return results


@router.post("/url", response_model=DocumentUploadResponse, status_code=status.HTTP_201_CREATED)
def ingest_url_endpoint(payload: UrlIngestRequest, db: Session = Depends(get_db)) -> DocumentUploadResponse:
    """Ingest and index clean article text from a public website URL."""
    try:
        doc, is_dup, dup_name = ingest_website_url(db=db, url=payload.url, custom_title=payload.title)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Failed to fetch URL: {exc}") from exc

    return DocumentUploadResponse(
        document=serialize_document(doc),
        duplicate_detected=is_dup,
        duplicate_type="exact" if is_dup else None,
        duplicate_of_filename=dup_name,
    )


@router.post("/note", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
def create_note_endpoint(payload: NoteCreateRequest, db: Session = Depends(get_db)) -> DocumentOut:
    """Create and index a personal Markdown note directly inside LifeVault."""
    if payload.category and payload.category not in SUPPORTED_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Unsupported category '{payload.category}'.")
    doc = create_quick_note(
        db=db,
        title=payload.title,
        content=payload.content,
        category=payload.category,
        tags=payload.tags,
    )
    return serialize_document(doc)


@router.get("", response_model=list[DocumentOut])
def list_documents(
    q: str | None = Query(default=None),
    file_type: str | None = Query(default=None),
    category: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    collection_id: int | None = Query(default=None),
    include_sample: bool = Query(default=True),
    only_sample: bool = Query(default=False),
    sort_by: str = Query(default="upload_date"),
    sort_order: str = Query(default="desc"),
    db: Session = Depends(get_db),
) -> list[DocumentOut]:
    """List documents with filtering, keyword search, and sorting."""
    query = db.query(Document).options(
        joinedload(Document.tag_links).joinedload(DocumentTag.tag),
        joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
    )

    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            Document.filename.ilike(term)
            | Document.summary.ilike(term)
            | Document.extracted_text.ilike(term)
        )
    if file_type:
        query = query.filter(Document.file_type == file_type)
    if category:
        query = query.filter(Document.category == category)
    if status_filter:
        query = query.filter(Document.processing_status == status_filter)
    if only_sample:
        query = query.filter(Document.is_sample.is_(True))
    elif not include_sample:
        query = query.filter(Document.is_sample.is_(False))
    if collection_id is not None:
        query = query.join(CollectionDocument).filter(CollectionDocument.collection_id == collection_id)

    sort_col_map = {
        "upload_date": Document.upload_date,
        "filename": Document.filename,
        "file_size": Document.file_size,
        "access_count": Document.access_count,
    }
    col = sort_col_map.get(sort_by, Document.upload_date)
    query = query.order_by(asc(col) if sort_order.lower() == "asc" else desc(col))

    docs = query.all()
    return [serialize_document(d) for d in docs]


@router.get("/{document_id}", response_model=DocumentDetailOut)
def get_document(
    document_id: int,
    track_access: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> DocumentDetailOut:
    """Fetch full document details, extracted text, tags, and collections."""
    doc = load_document_with_relations(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    if track_access:
        doc.access_count += 1
        doc.last_accessed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(doc)

    return serialize_document_detail(doc)


@router.get("/{document_id}/download")
def download_document(document_id: int, db: Session = Depends(get_db)) -> FileResponse:
    """Download the stored original file (or archived snapshot for notes/URLs)."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    settings = get_settings()
    try:
        safe_path = ensure_within_directory(settings.upload_path, Path(doc.file_path))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail="Invalid storage path.") from exc

    if not safe_path.exists() or not safe_path.is_file():
        raise HTTPException(status_code=404, detail="Stored file not found on disk.")

    return FileResponse(path=str(safe_path), filename=doc.filename)


@router.delete("/{document_id}", status_code=status.HTTP_200_OK)
def delete_document(document_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    """Delete document metadata, original stored file, and ChromaDB chunks."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    delete_document_completely(db, doc)
    return {"deleted": True, "document_id": document_id}


@router.get("/{document_id}/summary", response_model=dict)
def get_or_refresh_summary(
    document_id: int,
    refresh: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Get document summary or regenerate it using the configured LLM."""
    doc = load_document_with_relations(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    if refresh:
        settings = get_settings()
        if settings.is_llm_configured:
            try:
                llm = LLMService(settings)
                summary, _ = llm.summarize_document(doc.filename, doc.extracted_text)
                if summary:
                    doc.summary = summary
                    doc.summary_source = "llm"
                    db.commit()
            except LLMError as exc:
                raise HTTPException(status_code=502, detail=str(exc)) from exc
        else:
            doc.summary = build_extractive_summary(doc.extracted_text)
            doc.summary_source = "extractive"
            db.commit()

    return {
        "document_id": doc.id,
        "summary": doc.summary,
        "summary_source": doc.summary_source,
    }


@router.post("/{document_id}/reprocess", response_model=DocumentOut)
def reprocess_document_endpoint(document_id: int, db: Session = Depends(get_db)) -> DocumentOut:
    """Re-run extraction, chunking, embedding, and indexing for a document."""
    doc = load_document_with_relations(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    try:
        updated = reprocess_document(db, doc)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return serialize_document(updated)


@router.put("/{document_id}/tags", response_model=DocumentOut)
def update_document_tags(
    document_id: int,
    payload: DocumentTagUpdateRequest,
    db: Session = Depends(get_db),
) -> DocumentOut:
    """Replace tags on a document with a user-curated set."""
    doc = load_document_with_relations(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    for link in list(doc.tag_links):
        db.delete(link)
    db.flush()

    seen: set[str] = set()
    for raw in payload.tags:
        name = raw.strip().lower()[:64]
        if not name or name in seen:
            continue
        seen.add(name)
        tag = db.query(Tag).filter(Tag.name == name).first()
        if not tag:
            tag = Tag(name=name)
            db.add(tag)
            db.flush()
        db.add(DocumentTag(document_id=doc.id, tag_id=tag.id, source="manual", score=1.0))

    db.commit()
    reloaded = load_document_with_relations(db, document_id) or doc
    return serialize_document(reloaded)


@router.put("/{document_id}/category", response_model=DocumentOut)
def update_document_category(
    document_id: int,
    payload: DocumentCategoryUpdateRequest,
    db: Session = Depends(get_db),
) -> DocumentOut:
    """Override document category and sync metadata in ChromaDB."""
    if payload.category not in SUPPORTED_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Category must be one of: {', '.join(SUPPORTED_CATEGORIES)}")

    doc = load_document_with_relations(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc.category = payload.category
    doc.category_confidence = 1.0
    db.commit()
    get_vector_store().update_document_metadata(doc.id, payload.category)

    reloaded = load_document_with_relations(db, document_id) or doc
    return serialize_document(reloaded)


@router.get("/{document_id}/similar", response_model=list[SimilarDocumentOut])
def get_similar_documents(
    document_id: int,
    top_k: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
) -> list[SimilarDocumentOut]:
    """Return semantically similar documents ranked by cosine similarity."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    pairs = compute_similar_documents(db=db, document_id=document_id, top_k=top_k)
    return [SimilarDocumentOut(document=serialize_document(d), similarity=sim) for d, sim in pairs]
