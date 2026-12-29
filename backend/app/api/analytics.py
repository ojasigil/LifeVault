"""Analytics, K-Means clustering, category breakdown, and Knowledge Map endpoints."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.database.session import get_db
from app.ml.clustering import run_document_clustering
from app.ml.similarity import build_knowledge_map
from app.models.entities import (
    ActivityLog,
    ChatSession,
    Collection,
    CollectionDocument,
    Document,
    DocumentTag,
    SearchHistory,
    Tag,
)
from app.schemas.schemas import (
    ClusterInfo,
    ClusterPoint,
    ClusteringResponse,
    DashboardAnalyticsOut,
    KnowledgeMapResponse,
)
from app.services.ingestion import log_activity, serialize_document
from app.services.vector_store import get_vector_store

router = APIRouter(prefix="/api/analytics", tags=["Analytics & ML"])


def compute_storage_bytes() -> dict[str, int]:
    """Compute real local disk usage across uploads, vector store, and SQLite database."""
    settings = get_settings()

    def _dir_size(path: Path) -> int:
        if not path.exists():
            return 0
        return sum(f.stat().st_size for f in path.rglob("*") if f.is_file())

    uploads_bytes = _dir_size(settings.upload_path)
    vector_bytes = _dir_size(settings.chroma_path)
    db_bytes = 0
    if settings.resolved_database_url.startswith("sqlite:///"):
        db_file = Path(settings.resolved_database_url.removeprefix("sqlite:///"))
        db_bytes = db_file.stat().st_size if db_file.exists() else 0
    return {
        "uploads": int(uploads_bytes),
        "vector_store": int(vector_bytes),
        "database": int(db_bytes),
        "total": int(uploads_bytes + vector_bytes + db_bytes),
    }


@router.get("/dashboard", response_model=DashboardAnalyticsOut)
def get_dashboard_analytics(db: Session = Depends(get_db)) -> DashboardAnalyticsOut:
    """Return real database statistics, activity feeds, and document metrics for the dashboard."""
    total_docs = db.query(func.count(Document.id)).scalar() or 0
    user_docs = db.query(func.count(Document.id)).filter(Document.is_sample.is_(False)).scalar() or 0
    sample_docs = db.query(func.count(Document.id)).filter(Document.is_sample.is_(True)).scalar() or 0
    indexed_docs = (
        db.query(func.count(Document.id)).filter(Document.processing_status == "indexed").scalar() or 0
    )
    processing_docs = (
        db.query(func.count(Document.id))
        .filter(Document.processing_status.in_(["uploaded", "processing"]))
        .scalar()
        or 0
    )
    failed_docs = (
        db.query(func.count(Document.id)).filter(Document.processing_status == "failed").scalar() or 0
    )
    notes_and_urls = (
        db.query(func.count(Document.id))
        .filter(Document.file_type.in_(["md", "txt", "url"]))
        .scalar()
        or 0
    )
    total_collections = db.query(func.count(Collection.id)).scalar() or 0
    total_sessions = db.query(func.count(ChatSession.id)).scalar() or 0
    total_chunks = get_vector_store().count_chunks()

    cat_rows = (
        db.query(Document.category, func.count(Document.id))
        .group_by(Document.category)
        .order_by(desc(func.count(Document.id)))
        .all()
    )
    categories = [{"category": cat, "count": int(cnt)} for cat, cnt in cat_rows]

    tag_rows = (
        db.query(Tag.name, func.count(DocumentTag.document_id))
        .join(DocumentTag)
        .group_by(Tag.id)
        .order_by(desc(func.count(DocumentTag.document_id)))
        .limit(12)
        .all()
    )
    top_tags = [{"name": name, "count": int(cnt)} for name, cnt in tag_rows]

    recent_docs = (
        db.query(Document)
        .options(
            joinedload(Document.tag_links).joinedload(DocumentTag.tag),
            joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
        )
        .order_by(desc(Document.upload_date))
        .limit(5)
        .all()
    )

    frequent_docs = (
        db.query(Document)
        .options(
            joinedload(Document.tag_links).joinedload(DocumentTag.tag),
            joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
        )
        .filter(Document.access_count > 0)
        .order_by(desc(Document.access_count), desc(Document.last_accessed_at))
        .limit(5)
        .all()
    )

    recent_searches = (
        db.query(SearchHistory).order_by(desc(SearchHistory.created_at)).limit(6).all()
    )
    recent_activity = (
        db.query(ActivityLog).order_by(desc(ActivityLog.created_at)).limit(8).all()
    )

    return DashboardAnalyticsOut(
        total_documents=int(total_docs),
        user_documents=int(user_docs),
        sample_documents=int(sample_docs),
        indexed_documents=int(indexed_docs),
        processing_documents=int(processing_docs),
        failed_documents=int(failed_docs),
        notes_and_urls=int(notes_and_urls),
        total_chunks=int(total_chunks),
        total_collections=int(total_collections),
        total_chat_sessions=int(total_sessions),
        storage_bytes=compute_storage_bytes(),
        categories=categories,
        top_tags=top_tags,
        recent_documents=[serialize_document(d) for d in recent_docs],
        frequently_accessed=[serialize_document(d) for d in frequent_docs],
        recent_searches=[
            {
                "id": s.id,
                "query": s.query,
                "result_count": s.result_count,
                "top_score": s.top_score,
                "created_at": s.created_at.isoformat(),
            }
            for s in recent_searches
        ],
        recent_activity=[
            {
                "id": a.id,
                "action": a.action,
                "description": a.description,
                "document_id": a.document_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_activity
        ],
    )


@router.get("/categories", response_model=list[dict])
def get_category_breakdown(db: Session = Depends(get_db)) -> list[dict[str, object]]:
    """Return document counts and average classification confidence per category."""
    rows = (
        db.query(
            Document.category,
            func.count(Document.id),
            func.avg(Document.category_confidence),
        )
        .group_by(Document.category)
        .order_by(desc(func.count(Document.id)))
        .all()
    )
    return [
        {
            "category": cat,
            "count": int(count),
            "avg_confidence": round(float(avg_conf or 0.0), 3),
        }
        for cat, count, avg_conf in rows
    ]


@router.get("/clusters", response_model=ClusteringResponse)
def get_document_clusters(
    k: int | None = Query(default=None, ge=2, le=10),
    db: Session = Depends(get_db),
) -> ClusteringResponse:
    """Cluster indexed documents using K-Means on their embeddings with Silhouette evaluation."""
    docs = (
        db.query(Document)
        .options(
            joinedload(Document.tag_links).joinedload(DocumentTag.tag),
            joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
        )
        .filter(Document.processing_status == "indexed")
        .order_by(Document.id.asc())
        .all()
    )
    vector_store = get_vector_store()
    all_vecs = vector_store.get_all_document_embeddings()

    valid_docs = [d for d in docs if d.id in all_vecs]
    if not valid_docs:
        return ClusteringResponse(
            n_clusters=0,
            silhouette_score=None,
            total_documents=0,
            clusters=[],
            points=[],
            note="Upload and index documents to run K-Means clustering.",
        )

    doc_ids = [d.id for d in valid_docs]
    emb_matrix = np.stack([all_vecs[d.id] for d in valid_docs], axis=0)
    texts = [f"{d.filename}\n{d.extracted_text}" for d in valid_docs]

    result = run_document_clustering(
        doc_ids=doc_ids,
        embeddings=emb_matrix,
        texts=texts,
        requested_k=k,
    )

    docs_by_id = {d.id: d for d in valid_docs}
    label_by_cid = {c.cluster_id: c.label for c in result.clusters}
    for point in result.points:
        d = docs_by_id[point.doc_id]
        d.cluster_id = point.cluster_id
        d.cluster_label = label_by_cid.get(point.cluster_id)

    log_activity(
        db,
        action="cluster",
        description=f"Clustered {len(valid_docs)} documents into {result.n_clusters} topics (Silhouette: {result.silhouette_score})",
    )
    db.commit()

    cluster_infos = [
        ClusterInfo(
            cluster_id=c.cluster_id,
            label=c.label,
            keywords=c.keywords,
            document_count=len(c.doc_ids),
            documents=[serialize_document(docs_by_id[did]) for did in c.doc_ids if did in docs_by_id],
        )
        for c in result.clusters
    ]

    points = [
        ClusterPoint(
            document_id=p.doc_id,
            filename=docs_by_id[p.doc_id].filename,
            category=docs_by_id[p.doc_id].category,
            cluster_id=p.cluster_id,
            x=p.x,
            y=p.y,
            is_sample=docs_by_id[p.doc_id].is_sample,
        )
        for p in result.points
    ]

    return ClusteringResponse(
        n_clusters=result.n_clusters,
        silhouette_score=result.silhouette_score,
        total_documents=len(valid_docs),
        clusters=cluster_infos,
        points=points,
        note=result.note,
    )


@router.get("/knowledge-map", response_model=KnowledgeMapResponse)
def get_knowledge_map(
    threshold: float = Query(default=0.35, ge=0.1, le=0.95),
    db: Session = Depends(get_db),
) -> KnowledgeMapResponse:
    """Return Knowledge Map graph nodes and similarity edges derived from real embeddings."""
    return build_knowledge_map(db=db, threshold=threshold)
