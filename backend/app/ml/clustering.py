"""K-Means document clustering, Silhouette evaluation, PCA 2D projection, and topic labeling."""

from __future__ import annotations

from dataclasses import dataclass
import re

import numpy as np
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import silhouette_score


@dataclass(slots=True)
class ClusteredDocResult:
    doc_id: int
    cluster_id: int
    x: float
    y: float


@dataclass(slots=True)
class ClusterSummary:
    cluster_id: int
    label: str
    keywords: list[str]
    doc_ids: list[int]


@dataclass(slots=True)
class ClusteringOutput:
    n_clusters: int
    silhouette_score: float | None
    clusters: list[ClusterSummary]
    points: list[ClusteredDocResult]
    note: str | None = None


def _extract_cluster_keywords(texts: list[str], top_k: int = 3) -> list[str]:
    """Compute representative TF-IDF terms for a cluster of documents."""
    combined = [re.sub(r"\[Page \d+\]", " ", t[:6000]) for t in texts if t and t.strip()]
    if not combined:
        return ["general"]
    try:
        vec = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=200,
            token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9-]{2,20}\b",
        )
        mat = vec.fit_transform(combined)
        mean_scores = np.asarray(mat.mean(axis=0)).ravel()
        terms = vec.get_feature_names_out()
        top_indices = np.argsort(-mean_scores)
        chosen: list[str] = []
        for idx in top_indices:
            term = str(terms[idx])
            if not any(term in c or c in term for c in chosen):
                chosen.append(term)
            if len(chosen) >= top_k:
                break
        return chosen or ["general"]
    except ValueError:
        return ["general"]


def run_document_clustering(
    doc_ids: list[int],
    embeddings: np.ndarray,
    texts: list[str],
    requested_k: int | None = None,
) -> ClusteringOutput:
    """Cluster document embeddings with K-Means and project to 2D via PCA."""
    n_docs = len(doc_ids)
    if n_docs == 0:
        return ClusteringOutput(
            n_clusters=0,
            silhouette_score=None,
            clusters=[],
            points=[],
            note="No indexed documents available for clustering.",
        )

    if n_docs < 3:
        coords = np.zeros((n_docs, 2), dtype=np.float32)
        if n_docs == 2:
            coords[0] = [-0.5, 0.0]
            coords[1] = [0.5, 0.0]
        keywords = _extract_cluster_keywords(texts, top_k=3)
        label = " / ".join(w.title() for w in keywords[:2])
        return ClusteringOutput(
            n_clusters=1,
            silhouette_score=None,
            clusters=[ClusterSummary(cluster_id=0, label=label, keywords=keywords, doc_ids=list(doc_ids))],
            points=[
                ClusteredDocResult(doc_id=doc_ids[i], cluster_id=0, x=float(coords[i, 0]), y=float(coords[i, 1]))
                for i in range(n_docs)
            ],
            note="At least 3 indexed documents are needed for multi-cluster K-Means and Silhouette Score.",
        )

    # Choose optimal k via Silhouette Score if not explicitly requested
    max_k = min(7, n_docs - 1)
    best_k = 2
    best_labels: np.ndarray | None = None
    best_sil: float | None = None

    if requested_k is not None:
        k = max(2, min(requested_k, n_docs - 1))
        km = KMeans(n_clusters=k, n_init=10, random_state=42)
        best_labels = km.fit_predict(embeddings)
        best_k = k
        if len(set(best_labels)) > 1:
            best_sil = round(float(silhouette_score(embeddings, best_labels, metric="cosine")), 4)
    else:
        best_score = -2.0
        for k in range(2, max_k + 1):
            km = KMeans(n_clusters=k, n_init=10, random_state=42)
            labels = km.fit_predict(embeddings)
            if len(set(labels)) < 2:
                continue
            sil = float(silhouette_score(embeddings, labels, metric="cosine"))
            if sil > best_score:
                best_score = sil
                best_k = k
                best_labels = labels
                best_sil = round(sil, 4)

        if best_labels is None:
            km = KMeans(n_clusters=2, n_init=10, random_state=42)
            best_labels = km.fit_predict(embeddings)
            best_k = 2

    # 2D PCA projection for cluster scatter visualization
    pca = PCA(n_components=2, random_state=42)
    coords = pca.fit_transform(embeddings)

    grouped_indices: dict[int, list[int]] = {}
    for idx, cid in enumerate(best_labels):
        grouped_indices.setdefault(int(cid), []).append(idx)

    clusters: list[ClusterSummary] = []
    for cid in sorted(grouped_indices.keys()):
        idxs = grouped_indices[cid]
        cluster_texts = [texts[i] for i in idxs]
        keywords = _extract_cluster_keywords(cluster_texts, top_k=3)
        label = " · ".join(w.title() for w in keywords[:2])
        clusters.append(
            ClusterSummary(
                cluster_id=cid,
                label=label,
                keywords=keywords,
                doc_ids=[doc_ids[i] for i in idxs],
            )
        )

    points = [
        ClusteredDocResult(
            doc_id=doc_ids[i],
            cluster_id=int(best_labels[i]),
            x=round(float(coords[i, 0]), 4),
            y=round(float(coords[i, 1]), 4),
        )
        for i in range(n_docs)
    ]

    return ClusteringOutput(
        n_clusters=best_k,
        silhouette_score=best_sil,
        clusters=clusters,
        points=points,
    )
