"""Cosine similarity lookup and real-embedding Knowledge Map graph construction."""

from __future__ import annotations

import numpy as np
from sqlalchemy.orm import Session, joinedload

from app.models.entities import CollectionDocument, Document, DocumentTag
from app.schemas.schemas import KnowledgeEdge, KnowledgeMapResponse, KnowledgeNode
from app.services.vector_store import get_vector_store


def compute_similar_documents(
    db: Session,
    document_id: int,
    top_k: int = 5,
    min_similarity: float = 0.2,
) -> list[tuple[Document, float]]:
    """Find top_k indexed documents most similar to document_id by cosine similarity."""
    vector_store = get_vector_store()
    all_vecs = vector_store.get_all_document_embeddings()
    target_vec = all_vecs.get(document_id)
    if target_vec is None:
        return []

    scored: list[tuple[int, float]] = []
    for other_id, other_vec in all_vecs.items():
        if other_id == document_id:
            continue
        sim = float(np.dot(target_vec, other_vec))
        if sim >= min_similarity:
            scored.append((other_id, round(max(0.0, min(1.0, sim)), 4)))

    scored.sort(key=lambda item: item[1], reverse=True)
    top_pairs = scored[:top_k]
    if not top_pairs:
        return []

    ids = [doc_id for doc_id, _ in top_pairs]
    docs = (
        db.query(Document)
        .options(
            joinedload(Document.tag_links).joinedload(DocumentTag.tag),
            joinedload(Document.collection_links).joinedload(CollectionDocument.collection),
        )
        .filter(Document.id.in_(ids), Document.processing_status == "indexed")
        .all()
    )
    by_id = {d.id: d for d in docs}
    return [(by_id[doc_id], sim) for doc_id, sim in top_pairs if doc_id in by_id]


def build_knowledge_map(db: Session, threshold: float = 0.35) -> KnowledgeMapResponse:
    """Build document similarity graph from real document embeddings."""
    docs = (
        db.query(Document)
        .filter(Document.processing_status == "indexed")
        .order_by(Document.id.asc())
        .all()
    )
    vector_store = get_vector_store()
    all_vecs = vector_store.get_all_document_embeddings()

    nodes: list[KnowledgeNode] = []
    valid_docs: list[Document] = []
    for d in docs:
        nodes.append(
            KnowledgeNode(
                id=d.id,
                label=d.filename,
                category=d.category,
                file_type=d.file_type,
                chunk_count=d.chunk_count,
                cluster_id=d.cluster_id,
                is_sample=d.is_sample,
            )
        )
        if d.id in all_vecs:
            valid_docs.append(d)

    edges: list[KnowledgeEdge] = []
    if len(valid_docs) >= 2:
        mat = np.stack([all_vecs[d.id] for d in valid_docs], axis=0)
        sim_matrix = mat @ mat.T
        n = len(valid_docs)
        for i in range(n):
            for j in range(i + 1, n):
                sim = float(sim_matrix[i, j])
                if sim >= threshold:
                    edges.append(
                        KnowledgeEdge(
                            source=valid_docs[i].id,
                            target=valid_docs[j].id,
                            similarity=round(max(0.0, min(1.0, sim)), 4),
                        )
                    )

    edges.sort(key=lambda e: e.similarity, reverse=True)
    return KnowledgeMapResponse(nodes=nodes, edges=edges, threshold=threshold)
