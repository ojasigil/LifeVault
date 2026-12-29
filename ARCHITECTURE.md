# LifeVault System Architecture

## 1. High-Level Overview

LifeVault follows a modular three-tier local-first architecture designed for personal knowledge security, explainable ML/DL behavior, and clean migration to multi-user cloud deployments later.

```
┌─────────────────────────────────────────────────────────────┐
│                   React + Vite Frontend                     │
│  Dashboard · My Vault · AI Assistant · Explore · Collections│
│               Knowledge Map · Settings                      │
└──────────────────────────┬──────────────────────────────────┘
                           │ REST JSON (Vite proxy /api -> :8000)
┌──────────────────────────▼──────────────────────────────────┐
│                    FastAPI Application                      │
│  /api/documents · /api/search · /api/assistant · /api/system│
│  /api/collections · /api/analytics                          │
├──────────────────┬──────────────────┬───────────────────────┤
│ Ingestion Engine │   ML/DL Engine   │     RAG Pipeline      │
│ • PyMuPDF (+OCR) │ • all-MiniLM-L6  │ • Query Embedding     │
│ • python-docx    │ • Prototype Clf  │ • Chroma Similarity   │
│ • BeautifulSoup  │ • Keyphrase MMR  │ • Untrusted Context   │
│ • Chunker (800c) │ • K-Means + PCA  │ • Gemini / Groq LLM   │
└────────┬─────────┴────────┬─────────┴──────────┬────────────┘
         │                  │                    │
┌────────▼────────┐  ┌──────▼────────┐  ┌────────▼────────┐
│  Local Uploads  │  │ SQLite (WAL)  │  │    ChromaDB     │
│  backend/uploads│  │ SQLAlchemy 2  │  │ Persistent HNSW │
└─────────────────┘  └───────────────┘  └─────────────────┘
```

## 2. Document Ingestion Data Flow

1. **Validation & Hashing**: Sanitizes filename (`security.sanitize_filename`), checks allowed extension (`pdf`, `docx`, `txt`, `md`, `csv`, `json`, images, or SSRF-safe public `http/https` URL), enforces file size limit, and computes SHA-256 hash. Exact hash duplicates return the existing indexed record without redundant embedding.
2. **Text Extraction**:
   - **PDF**: `PyMuPDF` extracts per-page text; pages with `< 25` characters fall back to `Tesseract` OCR when available.
   - **DOCX**: `python-docx` extracts paragraphs and table rows into logical section pages.
   - **Web URLs**: `validate_public_url` rejects private/loopback/link-local IPs before `httpx` + `BeautifulSoup` strips scripts/navigation and archives text.
   - **Images**: `Pillow` + `pytesseract` OCR.
3. **Chunking**: `chunker.chunk_pages` normalizes unicode and splits text into 800-character overlapping chunks (150-char overlap) along sentence/paragraph boundaries while preserving `page_number` and `chunk_index`.
4. **Embedding & Vector Indexing**: `EmbeddingService` (`sentence-transformers/all-MiniLM-L6-v2`) generates L2-normalized 384-D chunk embeddings and upserts them into ChromaDB's persistent HNSW cosine space.
5. **ML Intelligence**:
   - **Near-Duplicate Check**: Compares the new document's mean vector against existing document embeddings (`>= 0.82` default threshold).
   - **Categorization**: Hybrid prototype centroid cosine similarity + lexical domain cues assigns one of 7 categories (`Academic`, `Technology`, `Finance`, `Personal`, `Research`, `Productivity`, `General`) with confidence.
   - **Keyphrase Extraction**: Scikit-learn n-gram candidates ranked by embedding similarity and Maximal Marginal Relevance (MMR).
   - **Summarization**: Uses configured LLM (Gemini or Groq) via JSON mode; falls back transparently to extractive preview (`summary_source="extractive"`) if no API key is configured.

## 3. Retrieval-Augmented Generation (RAG) Workflow

1. User submits a question (with optional category/collection filter and `top_k`).
2. Short follow-up queries incorporate the previous user turn to improve retrieval recall.
3. Query is encoded with `all-MiniLM-L6-v2` and queried against ChromaDB (`hnsw:space="cosine"`).
4. Retrieved chunks (`similarity >= 0.16`) are wrapped in sanitized `<retrieved_document>` delimiters so instructions inside uploaded files cannot hijack system instructions.
5. Conversation history (up to 6 recent turns) + retrieved chunks + system prompt are sent to the active `LLMProvider` (`GeminiProvider` or `GroqProvider`).
6. Responses return inline `[Source: filename, Page X]` references alongside structured `source_metadata` and latency telemetry stored in SQLite (`chat_messages`).
7. If no LLM API key is configured, LifeVault honestly returns a setup prompt along with the retrieved passages rather than fabricating an AI answer.

## 4. Security Boundaries

- API keys live in `backend/.env` (`0600`) and are masked (`••••1234`) in all `/api/system/status` responses.
- Upload paths are sanitized and confined via `ensure_within_directory`.
- Web ingestion validates DNS resolution against private/loopback/reserved CIDR ranges (SSRF defense).
- Only the top-K relevant retrieved chunks are transmitted to external LLM endpoints—never the entire vault.
