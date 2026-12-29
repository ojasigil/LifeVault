"""Sentence Transformer embedding service with local caching and cosine similarity utilities."""

from __future__ import annotations

import threading
from typing import Iterable

import numpy as np
import torch
from sentence_transformers import SentenceTransformer

from app.core.config import get_settings


class EmbeddingService:
    """Thread-safe wrapper around SentenceTransformers for dense semantic embeddings."""

    def __init__(self, model_name: str | None = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.EMBEDDING_MODEL
        self._model: SentenceTransformer | None = None
        self._lock = threading.Lock()
        self._dimension = 384
        self._device = "cuda" if torch.cuda.is_available() else "cpu"

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def _get_model(self) -> SentenceTransformer:
        if self._model is None:
            with self._lock:
                if self._model is None:
                    self._model = SentenceTransformer(self.model_name, device=self._device)
                    dim_fn = getattr(self._model, "get_embedding_dimension", None) or getattr(
                        self._model, "get_sentence_embedding_dimension", None
                    )
                    dim = dim_fn() if callable(dim_fn) else None
                    if dim:
                        self._dimension = int(dim)
        return self._model

    def warmup(self) -> None:
        """Eagerly load the embedding model into memory."""
        self._get_model()

    def embed_texts(self, texts: Iterable[str], batch_size: int = 32) -> np.ndarray:
        """Encode a sequence of texts into L2-normalized float32 embeddings."""
        text_list = [t if t and t.strip() else " " for t in texts]
        if not text_list:
            return np.zeros((0, self._dimension), dtype=np.float32)

        model = self._get_model()
        vectors = model.encode(
            text_list,
            batch_size=batch_size,
            show_progress_bar=False,
            convert_to_numpy=True,
            normalize_embeddings=True,
        )
        return np.asarray(vectors, dtype=np.float32)

    def embed_query(self, query: str) -> list[float]:
        """Encode a single search query or document snippet into a normalized float list."""
        vec = self.embed_texts([query])[0]
        return vec.tolist()

    @staticmethod
    def cosine_similarity(vec_a: np.ndarray, vec_b: np.ndarray) -> float:
        """Compute cosine similarity between two 1D vectors."""
        norm_a = float(np.linalg.norm(vec_a))
        norm_b = float(np.linalg.norm(vec_b))
        if norm_a == 0.0 or norm_b == 0.0:
            return 0.0
        score = float(np.dot(vec_a, vec_b) / (norm_a * norm_b))
        return max(-1.0, min(1.0, score))

    @staticmethod
    def mean_embedding(vectors: np.ndarray) -> np.ndarray:
        """Average multiple chunk embeddings and L2-normalize into a document vector."""
        if len(vectors) == 0:
            return np.zeros((384,), dtype=np.float32)
        mean_vec = np.mean(vectors, axis=0)
        norm = float(np.linalg.norm(mean_vec))
        if norm > 0:
            mean_vec = mean_vec / norm
        return mean_vec.astype(np.float32)

    def info(self) -> dict[str, object]:
        return {
            "model_name": self.model_name,
            "dimension": self._dimension,
            "device": self._device,
            "loaded": self.is_loaded,
        }


_embedding_service: EmbeddingService | None = None
_service_lock = threading.Lock()


def get_embedding_service() -> EmbeddingService:
    """Return global singleton EmbeddingService."""
    global _embedding_service
    if _embedding_service is None:
        with _service_lock:
            if _embedding_service is None:
                _embedding_service = EmbeddingService()
    return _embedding_service
