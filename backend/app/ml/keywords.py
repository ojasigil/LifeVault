"""Semantic keyphrase extraction using n-gram candidates, embeddings, and MMR."""

from __future__ import annotations

import re

import numpy as np
from sklearn.feature_extraction.text import CountVectorizer

from app.ml.embeddings import get_embedding_service


def extract_keywords(
    text: str,
    doc_embedding: np.ndarray | None = None,
    top_n: int = 6,
    diversity: float = 0.55,
) -> list[tuple[str, float]]:
    """Extract top_n diverse keyphrases using SentenceTransformer + Maximal Marginal Relevance."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if len(cleaned) < 20:
        return []

    sample = cleaned[:10000]
    try:
        vectorizer = CountVectorizer(
            ngram_range=(1, 2),
            stop_words="english",
            token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9+-]{2,24}\b",
            max_features=45,
        )
        matrix = vectorizer.fit_transform([sample])
        candidates = list(vectorizer.get_feature_names_out())
    except ValueError:
        candidates = []

    if not candidates:
        words = re.findall(r"\b[a-zA-Z][a-zA-Z0-9]{3,20}\b", sample.lower())
        seen: list[str] = []
        for w in words:
            if w not in seen:
                seen.append(w)
            if len(seen) >= top_n:
                break
        return [(w, 0.5) for w in seen]

    # Prefer phrases that don't purely duplicate substrings later via MMR
    counts = np.asarray(matrix.sum(axis=0)).ravel()
    freq_order = np.argsort(-counts)[:30]
    candidates = [candidates[i] for i in freq_order]

    embedder = get_embedding_service()
    if doc_embedding is None or len(doc_embedding) == 0:
        doc_embedding = embedder.embed_texts([sample[:3000]])[0]

    cand_embeddings = embedder.embed_texts(candidates)
    doc_sims = cand_embeddings @ doc_embedding
    cand_pair_sims = cand_embeddings @ cand_embeddings.T

    selected_indices: list[int] = []
    remaining = list(range(len(candidates)))

    best_first = int(np.argmax(doc_sims))
    selected_indices.append(best_first)
    remaining.remove(best_first)

    while remaining and len(selected_indices) < top_n:
        mmr_scores: list[tuple[float, int]] = []
        for idx in remaining:
            # Skip near-identical substring overlap (e.g. "neural" vs "neural network" if both close)
            cand_str = candidates[idx]
            redundant_sub = any(
                cand_str in candidates[s] or candidates[s] in cand_str for s in selected_indices
            )
            max_sim_selected = float(np.max(cand_pair_sims[idx, selected_indices]))
            mmr = (1.0 - diversity) * float(doc_sims[idx]) - diversity * max_sim_selected
            if redundant_sub:
                mmr -= 0.15
            mmr_scores.append((mmr, idx))

        mmr_scores.sort(key=lambda item: item[0], reverse=True)
        chosen = mmr_scores[0][1]
        selected_indices.append(chosen)
        remaining.remove(chosen)

    results: list[tuple[str, float]] = []
    for idx in selected_indices:
        score = max(0.0, min(1.0, float(doc_sims[idx])))
        results.append((candidates[idx], round(score, 3)))
    return results
