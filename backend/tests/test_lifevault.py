"""Automated backend tests for LifeVault core ingestion, ML, Chroma persistence, and RAG."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pymupdf
import pytest
from docx import Document as DocxBuilder
from fastapi.testclient import TestClient

# Configure isolated clean test paths BEFORE importing app modules
TEST_DIR = Path(__file__).resolve().parent / ".tmp_test_env"
shutil.rmtree(TEST_DIR, ignore_errors=True)
TEST_DIR.mkdir(parents=True, exist_ok=True)
os.environ["DATABASE_URL"] = f"sqlite:///{(TEST_DIR / 'test_lifevault.db').resolve()}"
os.environ["CHROMA_PERSIST_DIR"] = str((TEST_DIR / "chroma_store").resolve())
os.environ["UPLOAD_DIR"] = str((TEST_DIR / "uploads").resolve())
os.environ["GEMINI_API_KEY"] = ""
os.environ["GROQ_API_KEY"] = ""
os.environ["LLM_PROVIDER"] = "gemini"

from app.core.config import reload_settings  # noqa: E402
from app.database.session import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.vector_store import VectorStoreService, get_vector_store  # noqa: E402


@pytest.fixture(scope="module")
def client():
    reload_settings()
    init_db()
    with TestClient(app) as tc:
        yield tc


def _build_sample_pdf(path: Path, pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        page.insert_text((72, 72), text, fontsize=11)
    data = doc.tobytes()
    doc.close()
    path.write_bytes(data)
    return data


def _build_sample_docx(path: Path, paragraphs: list[str]) -> bytes:
    doc = DocxBuilder()
    for p in paragraphs:
        doc.add_paragraph(p)
    doc.save(str(path))
    return path.read_bytes()


def test_health_and_system_status(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    status_res = client.get("/api/system/status")
    assert status_res.status_code == 200
    body = status_res.json()
    assert body["llm_configured"] is False
    assert body["gemini_key_masked"] is None
    assert body["embedding_dimension"] == 384


def test_invalid_file_upload_rejected(client: TestClient):
    res = client.post(
        "/api/documents/upload",
        files={"file": ("malware.exe", b"MZbinary", "application/octet-stream")},
    )
    assert res.status_code == 400
    assert "Unsupported file format" in res.json()["detail"]

    empty_res = client.post(
        "/api/documents/upload",
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty_res.status_code == 400

    # SSRF protection check on URL ingestion
    ssrf_res = client.post(
        "/api/documents/url",
        json={"url": "http://127.0.0.1:8000/api/health"},
    )
    assert ssrf_res.status_code == 400

    # Batch upload rejects invalid extension upfront before indexing valid sibling
    batch_res = client.post(
        "/api/documents/upload-batch",
        files=[
            ("files", ("good.txt", b"Valid short text note for batch test.", "text/plain")),
            ("files", ("bad.exe", b"MZbinary", "application/octet-stream")),
        ],
    )
    assert batch_res.status_code == 400
    assert len(client.get("/api/documents").json()) == 0


def test_pdf_docx_txt_ingestion_and_deduplication(client: TestClient):
    pdf_bytes = _build_sample_pdf(
        TEST_DIR / "neural.pdf",
        [
            "Transformers use multi-head self-attention to model long-range sequence dependencies in NLP.",
            "Sentence Transformers encode passages into 384-dimensional vectors compared via cosine similarity.",
        ],
    )
    res1 = client.post(
        "/api/documents/upload",
        files={"file": ("neural_notes.pdf", pdf_bytes, "application/pdf")},
    )
    assert res1.status_code == 201
    data1 = res1.json()
    assert data1["duplicate_detected"] is False
    pdf_doc = data1["document"]
    assert pdf_doc["processing_status"] == "indexed"
    assert pdf_doc["page_count"] == 2
    assert pdf_doc["chunk_count"] >= 2

    # Exact duplicate upload should not duplicate vectors
    res_dup = client.post(
        "/api/documents/upload",
        files={"file": ("neural_copy.pdf", pdf_bytes, "application/pdf")},
    )
    assert res_dup.status_code == 201
    assert res_dup.json()["duplicate_detected"] is True
    assert res_dup.json()["duplicate_type"] == "exact"

    # Upload DOCX & TXT across distinct domains so clustering and search work
    docx_bytes = _build_sample_docx(
        TEST_DIR / "security.docx",
        [
            "Cybersecurity operations rely on firewall rules, TLS encryption, and SSRF protection.",
            "Linux network troubleshooting uses ss, journalctl, and ufw auditing for server hardening.",
        ],
    )
    res2 = client.post(
        "/api/documents/upload",
        files={
            "file": (
                "cybersecurity_guide.docx",
                docx_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert res2.status_code == 201
    assert res2.json()["document"]["processing_status"] == "indexed"

    res3 = client.post(
        "/api/documents/note",
        json={
            "title": "Relational Database ACID Notes",
            "content": "ACID guarantees atomicity, consistency, isolation, and durability in SQLite and PostgreSQL B+ Tree indexes.",
            "tags": ["sql", "databases"],
        },
    )
    assert res3.status_code == 201
    note_data = res3.json()
    assert note_data["processing_status"] == "indexed"
    tag_names = {t["name"] for t in note_data["tags"]}
    assert "sql" in tag_names and "databases" in tag_names


def test_semantic_search_and_clustering_and_knowledge_map(client: TestClient):
    # Semantic query "computer security" should match cybersecurity_guide.docx even without exact phrase
    search_res = client.post(
        "/api/search/semantic",
        json={"query": "computer security and network defense", "top_k": 5, "min_score": 0.1},
    )
    assert search_res.status_code == 200
    docs = search_res.json()["documents"]
    assert len(docs) >= 1
    assert docs[0]["document"]["filename"] == "cybersecurity_guide.docx"

    # Clustering with >= 3 docs
    cluster_res = client.get("/api/analytics/clusters")
    assert cluster_res.status_code == 200
    cdata = cluster_res.json()
    assert cdata["total_documents"] >= 3
    assert cdata["n_clusters"] >= 2
    assert cdata["silhouette_score"] is not None

    # Knowledge Map
    map_res = client.get("/api/analytics/knowledge-map?threshold=0.1")
    assert map_res.status_code == 200
    assert len(map_res.json()["nodes"]) >= 3


def test_rag_assistant_unconfigured_llm_graceful_and_chat_persistence(client: TestClient):
    chat_res = client.post(
        "/api/assistant/chat",
        json={"message": "How do Sentence Transformers represent text?"},
    )
    assert chat_res.status_code == 200
    body = chat_res.json()
    assert body["assistant_message"]["rag_metadata"]["llm_configured"] is False
    assert len(body["assistant_message"]["sources"]) >= 1
    assert "API key is not configured" in body["assistant_message"]["message"]

    sess_id = body["session_id"]
    sess_res = client.get(f"/api/assistant/sessions/{sess_id}")
    assert sess_res.status_code == 200
    assert len(sess_res.json()["messages"]) == 2


def test_collections_and_vector_persistence_and_deletion(client: TestClient):
    docs = client.get("/api/documents").json()
    target_id = docs[0]["id"]

    # Create collection and attach document
    col_res = client.post("/api/collections", json={"name": "Exam Prep", "description": "Core notes"})
    assert col_res.status_code == 201
    col_id = col_res.json()["id"]

    add_res = client.post(f"/api/collections/{col_id}/documents/{target_id}")
    assert add_res.status_code == 200
    assert add_res.json()["document_count"] == 1

    # Re-instantiate VectorStoreService from same persist directory to confirm disk persistence
    reloaded_store = VectorStoreService()
    initial_chunks = reloaded_store.count_chunks()
    assert initial_chunks >= 3

    # Delete document and verify both SQLite and Chroma vectors are removed
    del_res = client.delete(f"/api/documents/{target_id}")
    assert del_res.status_code == 200
    assert client.get(f"/api/documents/{target_id}").status_code == 404
    assert get_vector_store().count_chunks() < initial_chunks


def test_download_digest_and_sample_isolation(client: TestClient):
    # Verify download works for remaining user document
    remaining = client.get("/api/documents").json()
    assert len(remaining) >= 1
    doc_id = remaining[0]["id"]
    dl_res = client.get(f"/api/documents/{doc_id}/download")
    assert dl_res.status_code == 200
    assert len(dl_res.content) > 0

    # Generate knowledge digest
    digest_res = client.post("/api/automation/digest")
    assert digest_res.status_code == 200
    assert digest_res.json()["document_count"] >= 1

    # Load samples and verify user documents are preserved when samples are cleared
    load_res = client.post("/api/system/load-samples")
    assert load_res.status_code == 200
    assert load_res.json()["loaded"] >= 1

    user_docs_before = len(client.get("/api/documents?include_sample=false").json())
    clear_res = client.delete("/api/system/samples")
    assert clear_res.status_code == 200
    assert clear_res.json()["removed"] >= 1
    user_docs_after = len(client.get("/api/documents?include_sample=false").json())
    assert user_docs_before == user_docs_after
