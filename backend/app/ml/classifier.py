"""Hybrid embedding-prototype + domain-cue automatic document categorization."""

from __future__ import annotations

import re
import threading

import numpy as np

from app.ml.embeddings import get_embedding_service

CATEGORY_PROTOTYPES: dict[str, str] = {
    "Academic": (
        "university lecture notes, syllabus, homework assignment, exam study guide, "
        "semester coursework, textbook chapter, student grades, algorithms and data structures class"
    ),
    "Technology": (
        "software engineering, Linux troubleshooting, Python programming, FastAPI backend, "
        "databases, cloud infrastructure, cybersecurity, network security, Docker, APIs, DevOps"
    ),
    "Finance": (
        "personal budget, bank statement, investment portfolio, tax return, invoice, receipt, "
        "expense tracking, savings plan, financial report, stock market, cryptocurrency"
    ),
    "Personal": (
        "personal journal, daily reflection, travel itinerary, health notes, fitness routine, "
        "recipes, bucket list, family reminders, internship applications, resume, career goals"
    ),
    "Research": (
        "academic research paper, abstract, methodology, experimental results, neural networks, "
        "deep learning, transformers, literature review, hypothesis, benchmark evaluation, citations"
    ),
    "Productivity": (
        "project roadmap, meeting notes, action items, task checklist, sprint planning, "
        "workflow automation, time management, standard operating procedure, knowledge management"
    ),
    "General": (
        "miscellaneous reference document, general information, overview, handbook, summary notes"
    ),
}

CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "Academic": ("lecture", "syllabus", "exam", "midterm", "assignment", "homework", "semester", "course", "professor", "study", "dbms"),
    "Technology": ("python", "linux", "api", "docker", "database", "sql", "server", "cybersecurity", "network", "firewall", "git", "ssh"),
    "Finance": ("budget", "invoice", "tax", "expense", "salary", "investment", "revenue", "bank", "savings", "portfolio", "cost", "monthly", "finance"),
    "Personal": ("journal", "diary", "travel", "fitness", "health", "internship", "resume", "interview", "career", "personal", "checklist"),
    "Research": ("abstract", "methodology", "experiment", "dataset", "baseline", "transformer", "neural", "citation", "rag", "embeddings", "silhouette"),
    "Productivity": ("todo", "roadmap", "milestone", "meeting", "agenda", "sprint", "workflow", "action item", "schedule"),
}


class DocumentClassifier:
    """Zero-shot semantic centroid classifier enhanced with lexical domain cues."""

    def __init__(self) -> None:
        self._centroids: dict[str, np.ndarray] | None = None
        self._lock = threading.Lock()

    def _get_centroids(self) -> dict[str, np.ndarray]:
        if self._centroids is None:
            with self._lock:
                if self._centroids is None:
                    embedder = get_embedding_service()
                    labels = list(CATEGORY_PROTOTYPES.keys())
                    vectors = embedder.embed_texts([CATEGORY_PROTOTYPES[k] for k in labels])
                    self._centroids = {label: vec for label, vec in zip(labels, vectors)}
        return self._centroids

    def classify(
        self,
        text: str,
        doc_embedding: np.ndarray | None = None,
        filename: str = "",
    ) -> tuple[str, float]:
        """Classify a document into one of the supported categories with confidence [0, 1]."""
        sample_text = f"{filename}\n{text[:3000]}".strip()
        if not sample_text:
            return "General", 0.5

        embedder = get_embedding_service()
        if doc_embedding is None or len(doc_embedding) == 0:
            doc_embedding = embedder.embed_texts([sample_text])[0]

        title_clean = re.sub(r"[_\-.]+", " ", filename or "").strip()
        title_vec = embedder.embed_texts([title_clean])[0] if title_clean else None

        centroids = self._get_centroids()
        lowered = f"{title_clean} {sample_text}".lower()
        tokens = set(re.findall(r"[a-z]{2,}", lowered))

        scores: dict[str, float] = {}
        for category, centroid in centroids.items():
            semantic_sim = max(0.0, embedder.cosine_similarity(doc_embedding, centroid))
            title_sim = max(0.0, embedder.cosine_similarity(title_vec, centroid)) if title_vec is not None else 0.0
            kw_list = CATEGORY_KEYWORDS.get(category, ())
            kw_hits = sum(1 for kw in kw_list if (kw in lowered if " " in kw else kw in tokens))
            kw_bonus = min(0.32, kw_hits * 0.065)
            # Slightly penalize General so specific categories win when evidence exists
            penalty = -0.05 if category == "General" else 0.0
            scores[category] = (semantic_sim * 0.75) + (title_sim * 0.25) + kw_bonus + penalty

        best_cat = max(scores, key=lambda k: scores[k])
        sorted_vals = sorted(scores.values(), reverse=True)
        margin = (sorted_vals[0] - sorted_vals[1]) if len(sorted_vals) > 1 else sorted_vals[0]

        if scores[best_cat] < 0.18:
            return "General", 0.45

        # Calibrated confidence score between 0.40 and 0.98
        confidence = min(0.98, max(0.40, 0.52 + scores[best_cat] * 0.45 + margin * 0.5))
        return best_cat, round(float(confidence), 3)


_classifier = DocumentClassifier()


def classify_document(
    text: str,
    doc_embedding: np.ndarray | None = None,
    filename: str = "",
) -> tuple[str, float]:
    """Classify a document using the singleton semantic classifier."""
    return _classifier.classify(text=text, doc_embedding=doc_embedding, filename=filename)
