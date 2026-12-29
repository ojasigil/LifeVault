"""Persistent ChromaDB vector store wrapper for LifeVault document chunks."""

from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Any

import chromadb
import numpy as np

from app.core.config import get_settings


@dataclass(slots=True)
class RetrievedChunk:
    """Single retrieved chunk from ChromaDB with cosine similarity score."""

    chunk_id: str
    document_id: int
    filename: str
    file_type: str
    category: str
    page_number: int
    chunk_index: int
    text: str
    similarity: float
    is_sample: bool = False


class VectorStoreService:
    """Thread-safe wrapper around persistent ChromaDB collection."""

    def __init__(self) -> None:
        settings = get_settings()
        self._persist_dir = str(settings.chroma_path)
        self._collection_name = settings.CHROMA_COLLECTION_NAME
        self._lock = threading.Lock()
        self._client = chromadb.PersistentClient(path=self._persist_dir)
        self._collection = self._client.get_or_create_collection(
            name=self._collection_name,
            metadata={"hnsw:space": "cosine"},
        )

    def count_chunks(self) -> int:
        with self._lock:
            return int(self._collection.count())

    def add_document_chunks(
        self,
        document_id: int,
        texts: list[str],
        embeddings: np.ndarray,
        metadatas: list[dict[str, Any]],
    ) -> None:
        """Upsert chunk embeddings and metadata for a document."""
        if not texts:
            return
        ids = [f"doc_{document_id}_chunk_{m['chunk_index']}" for m in metadatas]
        vectors = embeddings.tolist()
        with self._lock:
            self._collection.upsert(
                ids=ids,
                documents=texts,
                embeddings=vectors,
                metadatas=metadatas,
            )

    def delete_document_chunks(self, document_id: int) -> None:
        """Delete all vector chunks belonging to a document."""
        with self._lock:
            self._collection.delete(where={"document_id": int(document_id)})

    def update_document_metadata(self, document_id: int, category: str) -> None:
        """Update category metadata on stored chunks when user overrides category."""
        with self._lock:
            res = self._collection.get(
                where={"document_id": int(document_id)},
                include=["metadatas"],
            )
            ids = res.get("ids") or []
            metas = res.get("metadatas") or []
            if not ids:
                return
            updated_metas = []
            for meta in metas:
                m = dict(meta or {})
                m["category"] = category
                updated_metas.append(m)
            self._collection.update(ids=ids, metadatas=updated_metas)

    def query_similar(
        self,
        query_embedding: list[float],
        top_k: int = 5,
        document_ids: list[int] | None = None,
        category: str | None = None,
        file_type: str | None = None,
    ) -> list[RetrievedChunk]:
        """Query ChromaDB for top_k semantically similar chunks."""
        total = self.count_chunks()
        if total == 0:
            return []

        clauses: list[dict[str, Any]] = []
        if document_ids is not None:
            if not document_ids:
                return []
            clauses.append({"document_id": {"$in": [int(d) for d in document_ids]}})
        if category:
            clauses.append({"category": category})
        if file_type:
            clauses.append({"file_type": file_type})

        where: dict[str, Any] | None = None
        if len(clauses) == 1:
            where = clauses[0]
        elif len(clauses) > 1:
            where = {"$and": clauses}

        n_results = min(max(1, top_k), total)
        with self._lock:
            results = self._collection.query(
                query_embeddings=[query_embedding],
                n_results=n_results,
                where=where,
                include=["documents", "metadatas", "distances"],
            )

        ids = (results.get("ids") or [[]])[0]
        docs = (results.get("documents") or [[]])[0]
        metas = (results.get("metadatas") or [[]])[0]
        dists = (results.get("distances") or [[]])[0]

        hits: list[RetrievedChunk] = []
        for chunk_id, text, meta, dist in zip(ids, docs, metas, dists):
            m = meta or {}
            # Chroma cosine distance = 1 - cosine_similarity
            sim = max(0.0, min(1.0, 1.0 - float(dist)))
            hits.append(
                RetrievedChunk(
                    chunk_id=str(chunk_id),
                    document_id=int(m.get("document_id", 0)),
                    filename=str(m.get("filename", "Unknown")),
                    file_type=str(m.get("file_type", "txt")),
                    category=str(m.get("category", "General")),
                    page_number=int(m.get("page_number", 1)),
                    chunk_index=int(m.get("chunk_index", 0)),
                    text=str(text or ""),
                    similarity=round(sim, 4),
                    is_sample=bool(m.get("is_sample", False)),
                )
            )
        return hits

    def get_document_embedding(self, document_id: int) -> np.ndarray | None:
        """Compute L2-normalized mean embedding across all chunks of a document."""
        with self._lock:
            res = self._collection.get(
                where={"document_id": int(document_id)},
                include=["embeddings"],
            )
        embs = res.get("embeddings")
        if embs is None or len(embs) == 0:
            return None
        arr = np.asarray(embs, dtype=np.float32)
        mean_vec = np.mean(arr, axis=0)
        norm = float(np.linalg.norm(mean_vec))
        if norm > 0:
            mean_vec = mean_vec / norm
        return mean_vec.astype(np.float32)

    def get_all_document_embeddings(self) -> dict[int, np.ndarray]:
        """Return normalized mean embedding for every indexed document in the store."""
        with self._lock:
            res = self._collection.get(include=["metadatas", "embeddings"])
        metas = res.get("metadatas") or []
        embs = res.get("embeddings")
        if embs is None or len(embs) == 0 or not metas:
            return {}

        grouped: dict[int, list[np.ndarray]] = {}
        for meta, emb in zip(metas, embs):
            if not meta or "document_id" not in meta:
                continue
            doc_id = int(meta["document_id"])
            grouped.setdefault(doc_id, []).append(np.asarray(emb, dtype=np.float32))

        doc_vectors: dict[int, np.ndarray] = {}
        for doc_id, vecs in grouped.items():
            mean_vec = np.mean(np.stack(vecs, axis=0), axis=0)
            norm = float(np.linalg.norm(mean_vec))
            if norm > 0:
                mean_vec = mean_vec / norm
            doc_vectors[doc_id] = mean_vec.astype(np.float32)
        return doc_vectors

    def clear_all(self) -> None:
        """Drop and recreate the Chroma collection."""
        with self._lock:
            self._client.delete_collection(name=self._collection_name)
            self._collection = self._client.get_or_create_collection(
                name=self._collection_name,
                metadata={"hnsw:space": "cosine"},
            )


_vector_store: VectorStoreService | None = None
_vs_lock = threading.Lock()


def get_vector_store() -> VectorStoreService:
    """Return global singleton VectorStoreService."""
    global _vector_store
    if _vector_store is None:
        with _vs_lock:
            if _vector_store is None:
                _vector_store = VectorStoreService()
    return _vector_store
