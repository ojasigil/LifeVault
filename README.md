# LifeVault — AI-Powered Personal Knowledge Management & Retrieval System

LifeVault is a local-first, full-stack **Personal Second Brain** powered by **Sentence Transformers**, **ChromaDB**, **Scikit-learn**, **FastAPI**, and **React + Tailwind CSS**. Users can store PDFs, DOCX files, Markdown/text notes, web articles, and screenshots, automatically categorize and tag them with ML/DL, explore semantic clusters and a similarity knowledge graph, and converse with their knowledge base through a grounded Retrieval-Augmented Generation (RAG) assistant.

---

## Problem Statement & Objectives

Personal documents, college lecture notes, research papers, web bookmarks, and troubleshooting guides quickly scatter across folders and devices, making keyword search (`Ctrl+F`) ineffective when users remember *concepts* rather than exact wording.

**LifeVault's core objectives:**
1. Centralize personal documents, notes, and saved web articles with local storage and SQLite metadata.
2. Automatically extract, clean, normalize, and chunk multi-format content (PDF with OCR fallback, DOCX, TXT/MD, HTML URLs, Images).
3. Generate dense semantic embeddings (`all-MiniLM-L6-v2`, 384 dimensions) persisted in ChromaDB.
4. Enable conceptual **semantic search** beyond exact keyword overlap.
5. Provide a source-cited **RAG AI Assistant** using modular Gemini or Groq LLM providers with conversation history.
6. Apply practical ML/DL techniques: prototype-centroid classification, embedding-MMR keyword extraction, K-Means clustering with Silhouette evaluation, PCA 2D visualization, and exact/near-duplicate detection.

---

## Key Features

- **Dashboard**: Live database metrics, storage breakdown, category distribution chart, recent AI & vault activity feed, frequently accessed tracking, quick upload, quick AI prompt, and one-click Knowledge Digest generation.
- **My Vault**: Multi-file drag-and-drop upload, web URL ingestion (with SSRF defense), quick Markdown notes, grid/list toggle, filtering/sorting, duplicate detection badges, and a full Document Inspector drawer (summary, editable tags, category override, collection membership, extracted text, similar docs).
- **AI Assistant (RAG)**: Multi-turn chat persisted in SQLite, configurable Top-K and category/collection scope, inline `[Source: filename, Page X]` citations linking directly to source documents, prompt-injection delimiter hygiene, and graceful setup guidance when no API key is configured.
- **Explore**:
  - *Semantic Search*: Conceptual retrieval with chunk snippets, cosine similarity scores, latency telemetry, and auto-extracted topic tags.
  - *K-Means Topic Clustering*: Automatic optimal-k selection via Cosine Silhouette Score, TF-IDF cluster labeling, and interactive 2D PCA ScatterPlot.
- **Collections**: Manual user-curated groups independent of automatic AI categories.
- **Knowledge Map**: Interactive embedding-similarity graph with adjustable cosine threshold slider and node relationship inspector.
- **Settings**: Modular switching between **Google Gemini** and **Groq**, masked API key storage in `backend/.env`, live connection testing, n8n webhook integration, sample dataset loader, and dark/light mode.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite, Tailwind CSS, Lucide React, Recharts |
| **Backend** | Python 3.12, FastAPI, Uvicorn, Pydantic v2, httpx |
| **Databases** | SQLite + SQLAlchemy 2.0 (PostgreSQL-ready), ChromaDB (persistent HNSW cosine store) |
| **ML / DL / NLP** | PyTorch, Sentence Transformers (`all-MiniLM-L6-v2`), Scikit-learn (K-Means, Silhouette, PCA, TF-IDF), NumPy, Pandas |
| **Extraction & OCR** | PyMuPDF (`fitz`), `python-docx`, BeautifulSoup4, Pillow + Tesseract OCR |
| **Generative AI** | Modular REST providers for Google Gemini API and Groq API |

---

## Project Structure

```
LifeVault/
├── backend/
│   ├── app/
│   │   ├── api/                 # FastAPI route handlers (documents, search, assistant, collections, analytics, system)
│   │   ├── core/                # Settings (.env), security helpers (sanitization, SSRF, prompt hygiene)
│   │   ├── database/            # SQLAlchemy engine, SQLite PRAGMA WAL/FK setup, init_db
│   │   ├── document_processing/ # PDF/DOCX/TXT/Image/URL extractors & boundary-aware chunker
│   │   ├── ml/                  # Embeddings, semantic classifier, MMR keyphrases, K-Means clustering, Knowledge Map
│   │   ├── models/              # SQLAlchemy ORM models
│   │   ├── rag/                 # Grounded RAG pipeline with citation tracking
│   │   ├── schemas/             # Pydantic request/response schemas
│   │   ├── services/            # Ingestion pipeline, ChromaDB wrapper, LLM providers, sample loader
│   │   └── main.py              # FastAPI entrypoint & optional background digest scheduler
│   ├── tests/                   # Pytest integration & API tests
│   ├── uploads/                 # Stored original files & snapshots
│   ├── vector_store/            # Persistent ChromaDB storage
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/          # Reusable UI (DocumentDrawer, UploadModal, Badges, Toasts)
│   │   ├── context/             # Global app state, notifications, theme, drawer control
│   │   ├── layouts/             # Persistent sidebar & header shell
│   │   ├── pages/               # Dashboard, My Vault, AI Assistant, Explore, Collections, Knowledge Map, Settings
│   │   └── services/            # Typed fetch API client & formatters
│   ├── package.json
│   └── vite.config.js
├── sample_data/                 # Curated demo documents (PDF, DOCX, MD, TXT, PNG OCR)
├── experiments/                 # Jupyter notebooks & reproducible ML evaluation script
├── ARCHITECTURE.md              # Detailed system architecture & data flow
├── API.md                       # REST endpoint reference
├── setup.sh                     # Linux one-step setup script
└── start.sh                     # Launches FastAPI (:8000) + Vite (:5173)
```

---

## Setup & Running Instructions (Linux)

### Prerequisites
- Python 3.11+ (3.12 recommended; `uv` supported automatically)
- Node.js 18+ and npm
- Optional: `tesseract-ocr` for image/scanned-PDF OCR

### 1. One-Step Setup
```bash
chmod +x setup.sh start.sh
./setup.sh            # Fast CPU PyTorch setup (~212 MB)
# Optional NVIDIA GPU CUDA setup:
# ./setup.sh --cuda
```

### 2. Configure Environment Variables (Optional for Local Search, Required for LLM Chat)
Edit `backend/.env` (created from `backend/.env.example`) or configure directly from the **Settings** tab in the UI:
```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash
# Or switch to Groq:
# LLM_PROVIDER=groq
# GROQ_API_KEY=your_groq_api_key_here
# GROQ_MODEL=openai/gpt-oss-120b
```

### 3. Start LifeVault
```bash
./start.sh
```
- **Frontend App**: http://localhost:5173
- **Backend API**: http://localhost:8000
- **Swagger API Docs**: http://localhost:8000/docs

---

## ML/DL & RAG Methodology

- **Text Embeddings**: Every document is split into 800-character overlapping chunks (`150` char overlap) preserving page numbers. `sentence-transformers/all-MiniLM-L6-v2` maps each chunk to an L2-normalized 384-dimensional vector.
- **Cosine Similarity**: Because embeddings are unit-normed, inner product equals exact cosine similarity ($\cos\theta = \mathbf{u} \cdot \mathbf{v}$), powering semantic search, near-duplicate detection, related-document lookup, and the Knowledge Map.
- **Automatic Categorization**: Encodes domain prototypes for 7 categories into embedding space and combines cosine similarity with lexical domain cues to assign categories and calibrated confidence scores.
- **Keyphrase Extraction**: Extracts n-gram candidates via `CountVectorizer`, scores them against the document embedding, and applies **Maximal Marginal Relevance (MMR)** to avoid redundant tags.
- **Unsupervised Clustering**: `KMeans` runs over document mean embeddings, selecting optimal $k$ via Cosine **Silhouette Score** and projecting vectors via **2D PCA** for interactive visualization.
- **Retrieval-Augmented Generation (RAG)**: Encodes the user's question (incorporating recent turn context for short follow-ups), retrieves Top-K chunks from ChromaDB, sanitizes context inside `<retrieved_document>` tags against prompt injection, and instructs the LLM to cite `[Source: filename, Page X]` or state when evidence is missing.

---

## Testing & Evaluation

### Run Automated Backend Tests
```bash
cd backend
.venv/bin/pytest -v
```

### Run ML Evaluation Script (`sample_data/`)
```bash
backend/.venv/bin/python experiments/run_evaluation.py
```

Measured evaluation on the 10-document `sample_data/` corpus (22 chunks across PDF, DOCX, MD, TXT, PNG OCR; CPU inference):
- **Classification Accuracy**: `1.000` (`Macro F1 = 1.000` across `Academic`, `Research`, `Technology`, `Personal`, `Finance`, `Productivity`)
- **Semantic Retrieval**: `Mean P@1 = 1.000`, `Mean Recall@3 = 1.000`, `MRR = 1.000`, `Mean Latency = 7.7 ms`
- **K-Means Clustering**: Optimal `K = 3`, `Cosine Silhouette Score = 0.1853`
Interactive Jupyter notebooks are also available in `experiments/`:
- `experiments/embeddings.ipynb`
- `experiments/clustering.ipynb`
- `experiments/model_evaluation.ipynb`

---

## Additional Documentation & Future Scope
- See [Architecture Guide](ARCHITECTURE.md) and [API Reference](API.md).
- **Future Scope**: Multi-user authentication, PostgreSQL + pgvector migration, Whisper audio transcription, local Ollama LLM provider, browser extension clipper, and hybrid BM25 + dense vector re-ranking.
