"""Reproducible ML & RAG evaluation script on sample_data (no fabricated metrics)."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import numpy as np
from sklearn.metrics import accuracy_score, f1_score

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", f"sqlite:///{(Path(__file__).resolve().parent / '.eval_db.sqlite').resolve()}")
os.environ.setdefault("CHROMA_PERSIST_DIR", str((Path(__file__).resolve().parent / ".eval_chroma").resolve()))
os.environ.setdefault("UPLOAD_DIR", str((Path(__file__).resolve().parent / ".eval_uploads").resolve()))

from app.database.session import SessionLocal, init_db  # noqa: E402
from app.ml.classifier import classify_document  # noqa: E402
from app.ml.clustering import run_document_clustering  # noqa: E402
from app.ml.embeddings import get_embedding_service  # noqa: E402
from app.services.sample_loader import load_sample_documents  # noqa: E402
from app.services.vector_store import get_vector_store  # noqa: E402
from app.models.entities import Document  # noqa: E402


GROUND_TRUTH_CATEGORIES = {
    "ml_fundamentals_notes.md": "Research",
    "neural_networks_rag_paper.md": "Research",
    "rag_architecture_guide.pdf": "Research",
    "architecture_whiteboard_ocr.png": "Research",
    "dbms_study_guide.md": "Academic",
    "operating_systems_notes.docx": "Academic",
    "linux_cybersecurity_notes.txt": "Technology",
    "internship_career_plan.md": "Personal",
    "personal_finance_budget.txt": "Finance",
    "productivity_sprint_roadmap.md": "Productivity",
}

EVAL_QUERIES = [
    ("computer security network firewall hardening", {"linux_cybersecurity_notes.txt"}),
    ("self-attention transformer embeddings RAG", {"neural_networks_rag_paper.md"}),
    ("ACID transactions B+ tree database normalization", {"dbms_study_guide.md"}),
    ("virtual memory paging deadlock scheduling", {"operating_systems_notes.docx"}),
    ("silhouette score k-means supervised overfitting", {"ml_fundamentals_notes.md"}),
    ("monthly budget savings expenses cloud cost", {"personal_finance_budget.txt"}),
    ("summer internship interview preparation resume", {"internship_career_plan.md"}),
    ("weekly sprint planning backlog action items", {"productivity_sprint_roadmap.md"}),
    ("tesseract ocr screenshots spatial convolution kernels", {"architecture_whiteboard_ocr.png"}),
]


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        load_sample_documents(db)
        docs = db.query(Document).filter(Document.processing_status == "indexed").all()
        embedder = get_embedding_service()
        vs = get_vector_store()
        all_vecs = vs.get_all_document_embeddings()

        print(f"=== LifeVault ML Evaluation ({len(docs)} documents, {vs.count_chunks()} chunks) ===\n")

        # 1. Classification Evaluation
        y_true, y_pred = [], []
        for doc in docs:
            if doc.filename in GROUND_TRUTH_CATEGORIES:
                pred_cat, conf = classify_document(doc.extracted_text, doc_embedding=all_vecs.get(doc.id), filename=doc.filename)
                y_true.append(GROUND_TRUTH_CATEGORIES[doc.filename])
                y_pred.append(pred_cat)
                print(f"Classify: {doc.filename:34s} true={GROUND_TRUTH_CATEGORIES[doc.filename]:12s} pred={pred_cat:12s} conf={conf:.3f}")

        if y_true:
            acc = accuracy_score(y_true, y_pred)
            f1 = f1_score(y_true, y_pred, average="macro", zero_division=0)
            print(f"\nClassification Accuracy: {acc:.3f} | Macro F1: {f1:.3f}\n")

        # 2. Semantic Retrieval Precision@1, Precision@3, Recall@3, MRR & Latency
        k = 3
        p1_list, precisions, recalls, rr_list, latencies = [], [], [], [], []
        for query, expected_files in EVAL_QUERIES:
            t0 = time.perf_counter()
            q_vec = embedder.embed_query(query)
            hits = vs.query_similar(q_vec, top_k=12)
            lat_ms = (time.perf_counter() - t0) * 1000
            latencies.append(lat_ms)

            seen_docs: list[str] = []
            for h in hits:
                if h.filename not in seen_docs:
                    seen_docs.append(h.filename)
                if len(seen_docs) >= k:
                    break

            relevant_in_top_k = sum(1 for name in seen_docs if name in expected_files)
            p1 = 1.0 if (seen_docs and seen_docs[0] in expected_files) else 0.0
            prec = relevant_in_top_k / k
            rec = relevant_in_top_k / len(expected_files)
            rr = 0.0
            for rank, name in enumerate(seen_docs, start=1):
                if name in expected_files:
                    rr = 1.0 / rank
                    break
            p1_list.append(p1)
            precisions.append(prec)
            recalls.append(rec)
            rr_list.append(rr)
            print(f"Query: '{query[:42]:42s}' -> Top-{k}: {seen_docs} | P@1={p1:.2f} R@{k}={rec:.2f} | {lat_ms:.1f}ms")

        print(
            f"\nMean P@1: {np.mean(p1_list):.3f} | Mean P@{k}: {np.mean(precisions):.3f} | "
            f"Mean Recall@{k}: {np.mean(recalls):.3f} | MRR: {np.mean(rr_list):.3f} | Mean Latency: {np.mean(latencies):.1f}ms\n"
        )

        # 3. K-Means Clustering Silhouette Evaluation
        valid_docs = [d for d in docs if d.id in all_vecs]
        if len(valid_docs) >= 3:
            emb_mat = np.stack([all_vecs[d.id] for d in valid_docs], axis=0)
            out = run_document_clustering([d.id for d in valid_docs], emb_mat, [d.extracted_text for d in valid_docs])
            print(f"Clustering: Optimal K={out.n_clusters}, Cosine Silhouette Score={out.silhouette_score}")
            for cl in out.clusters:
                print(f"  Cluster {cl.cluster_id}: {cl.label} ({len(cl.doc_ids)} docs) -> keywords={cl.keywords}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
