"""Helper to load and cleanly mark demonstration sample documents from sample_data/."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.config import BACKEND_DIR
from app.models.entities import Document
from app.services.ingestion import delete_document_completely, ingest_uploaded_file

SAMPLE_DATA_DIR = BACKEND_DIR.parent / "sample_data"


def load_sample_documents(db: Session) -> dict[str, int]:
    """Ingest all files from sample_data/ marked explicitly with is_sample=True."""
    if not SAMPLE_DATA_DIR.exists():
        return {"loaded": 0, "skipped": 0}

    loaded = 0
    skipped = 0
    for path in sorted(SAMPLE_DATA_DIR.iterdir()):
        if not path.is_file() or path.name.startswith("."):
            continue
        raw_bytes = path.read_bytes()
        _, is_dup, dup_type, _ = ingest_uploaded_file(
            db=db,
            original_filename=path.name,
            raw_bytes=raw_bytes,
            is_sample=True,
        )
        if is_dup and dup_type == "exact":
            skipped += 1
        else:
            loaded += 1

    return {"loaded": loaded, "skipped": skipped}


def clear_sample_documents(db: Session) -> int:
    """Delete only sample demonstration documents (preserving user uploads)."""
    sample_docs = db.query(Document).filter(Document.is_sample.is_(True)).all()
    count = len(sample_docs)
    for doc in sample_docs:
        delete_document_completely(db, doc)
    return count
