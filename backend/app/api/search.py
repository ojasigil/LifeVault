"""Semantic search and faceted discovery API endpoints."""

from __future__ import annotations

import time

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func
from sqlalchemy.orm import Session, joinedload

from app.core.config import SUPPORTED_CATEGORIES
from app.database.session import get_db
from app.ml.embeddings import get_embedding_service
from app.models.entities import (
    CollectionDocument,
    Document,
    DocumentTag,
    SearchHistory,
    Tag,
)
from app.schemas.schemas import (
    SearchChunkHit,
    SearchDocumentHit,
    SemanticSearchRequest,
    SemanticSearchResponse,
)
from app.services.ingestion import serialize_document
from app.services.vector_store import get_vector_store

router = APIRouter(prefix="/api/search", tags=["Semantic Search"])


@router.post("/semantic", response_model=SemanticSearchResponse)
def semantic_search(payload: SemanticSearchRequest, db: Session = Depends(get_db)) -> SemanticSearchResponse:
    """Perform semantic similarity search across indexed document chunks."""
    t0 = time.perf_counter()
    embedder = get_embedding_service()
    vector_store = get_vector_store()

    allowed_doc_ids: list[int] | None = None
    if payload.collection_id is not None:
        links = (
            db.query(CollectionDocument.document_id)
            .filter(CollectionDocument.collection_id == payload.collection_id)
            .all()
        )
        allowed_doc_ids = [row[0] for row in links]

    total_chunks = vector_store.count_chunks()
    query_vec = embedder.embed_query(payload.query)

    # Request extra chunks so document-level grouping yields rich hits
    chunk_hits = vector_store.query_similar(
        query_embedding=query_vec,
        top_k=min(max(payload.top_k * 3, 12), 45),
        document_ids=allowed_doc_ids,
        category=payload.category,
        file_type=payload.file_type,
    )

    filtered_chunks = [c for c in chunk_hits if c.similarity >= payload.min_score]
    chunk_models: list[SearchChunkHit] = []
    grouped: dict[int, list[SearchChunkHit]] = {}

    for hit in filtered_chunks:
        snippet = " ".join(hit.text.split())
        if len(snippet) > 300:
            snippet = snippet[:297].rstrip() + "..."
        item = SearchChunkHit(
            document_id=hit.document_id,
            filename=hit.filename,
            file_type=hit.file_type,
            category=hit.category,
            page_number=hit.page_number,
            chunk_index=hit.chunk_index,
            similarity=hit.similarity,
            snippet=snippet,
            is_sample=hit.is_sample,
        )
        chunk_models.append(item)
        grouped.setdefault(hit.document_id, []).append(item)

    doc_ids = list(grouped.keys())
    docs_map: dict[int, Document] = {}
    if doc_ids:
        docs = (
            db.query(Document)
            .options(
                joinedload(Document.tag_links).joinedload(DocumentTag.tag),
                joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
            )
            .filter(Document.id.in_(doc_ids))
            .all()
        )
        docs_map = {d.id: d for d in docs}

    doc_hits: list[SearchDocumentHit] = []
    for doc_id, hits in grouped.items():
        if doc_id not in docs_map:
            continue
        hits.sort(key=lambda h: h.similarity, reverse=True)
        doc_hits.append(
            SearchDocumentHit(
                document=serialize_document(docs_map[doc_id]),
                best_score=hits[0].similarity,
                matching_chunks=hits[:3],
            )
        )

    doc_hits.sort(key=lambda d: d.best_score, reverse=True)
    doc_hits = doc_hits[: payload.top_k]

    latency_ms = round((time.perf_counter() - t0) * 1000, 1)
    top_score = doc_hits[0].best_score if doc_hits else None

    db.add(
        SearchHistory(
            query=payload.query.strip()[:480],
            result_count=len(doc_hits),
            top_score=top_score,
        )
    )
    db.commit()

    return SemanticSearchResponse(
        query=payload.query,
        latency_ms=latency_ms,
        total_chunks_searched=total_chunks,
        documents=doc_hits,
        chunks=chunk_models[: payload.top_k * 2],
    )


@router.get("/filters", response_model=dict)
def get_search_filters(db: Session = Depends(get_db)) -> dict[str, object]:
    """Return facet counts for categories, file types, top tags, and recent searches."""
    cat_rows = (
        db.query(Document.category, func.count(Document.id))
        .filter(Document.processing_status == "indexed")
        .group_by(Document.category)
        .all()
    )
    type_rows = (
        db.query(Document.file_type, func.count(Document.id))
        .filter(Document.processing_status == "indexed")
        .group_by(Document.file_type)
        .all()
    )
    tag_rows = (
        db.query(Tag.name, func.count(DocumentTag.document_id))
        .join(DocumentTag)
        .group_by(Tag.id)
        .order_by(desc(func.count(DocumentTag.document_id)))
        .limit(24)
        .all()
    )
    recent = (
        db.query(SearchHistory)
        .order_by(desc(SearchHistory.created_at))
        .limit(10)
        .all()
    )

    return {
        "supported_categories": SUPPORTED_CATEGORIES,
        "categories": [{"name": name, "count": count} for name, count in cat_rows],
        "file_types": [{"name": name, "count": count} for name, count in type_rows],
        "tags": [{"name": name, "count": count} for name, count in tag_rows],
        "recent_searches": [
            {
                "id": r.id,
                "query": r.query,
                "result_count": r.result_count,
                "top_score": r.top_score,
                "created_at": r.created_at.isoformat(),
            }
            for r in recent
        ],
    }
