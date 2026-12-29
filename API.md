# LifeVault REST API Reference

Interactive Swagger UI is available at `http://localhost:8000/docs` when the backend is running.

## Documents (`/api/documents`)
- `POST /api/documents/upload` — Multipart upload (`file`), validates type/size, deduplicates by SHA-256, extracts, chunks, embeds, classifies, tags, and indexes.
- `POST /api/documents/upload-batch` — Sequential multi-file upload.
- `POST /api/documents/url` — Body `{ "url": "...", "title": "..." }` to archive & index a public webpage.
- `POST /api/documents/note` — Body `{ "title": "...", "content": "...", "category": "...", "tags": [...] }` to save a Markdown note directly.
- `GET /api/documents` — Query filters: `q`, `file_type`, `category`, `status`, `collection_id`, `include_sample`, `only_sample`, `sort_by`, `sort_order`.
- `GET /api/documents/{id}` — Full metadata, summary, tags, collections, and extracted text (increments `access_count` unless `track_access=false`).
- `DELETE /api/documents/{id}` — Removes SQLite metadata, local file, and ChromaDB chunks.
- `GET /api/documents/{id}/summary?refresh=true` — Returns or regenerates summary.
- `POST /api/documents/{id}/reprocess` — Re-runs extraction and indexing.
- `PUT /api/documents/{id}/tags` — Replaces document tags.
- `PUT /api/documents/{id}/category` — Updates category and syncs ChromaDB chunk metadata.
- `GET /api/documents/{id}/similar?top_k=5` — Cosine similarity document recommendations.

## Semantic Search (`/api/search`)
- `POST /api/search/semantic` — Body `{ "query", "top_k", "category", "file_type", "collection_id", "min_score" }`. Logs query to `search_history` and returns grouped document + chunk hits with latency.
- `GET /api/search/filters` — Facet counts for categories, file types, tags, and recent searches.

## AI Assistant (`/api/assistant`)
- `POST /api/assistant/chat` — Body `{ "message", "session_id", "top_k", "category", "collection_id" }`. Persists user & assistant turns with retrieved citations and RAG latency metadata.
- `GET /api/assistant/sessions` — Lists saved chat sessions.
- `GET /api/assistant/sessions/{id}` — Full message history with source metadata.
- `PATCH /api/assistant/sessions/{id}` — Renames chat session.
- `DELETE /api/assistant/sessions/{id}` — Deletes session and messages.

## Collections (`/api/collections`)
- `POST /api/collections` — Create collection.
- `GET /api/collections` — List collections with member documents.
- `GET /api/collections/{id}` — Get single collection.
- `PUT /api/collections/{id}` — Rename or update description/color.
- `DELETE /api/collections/{id}` — Delete collection (preserves documents).
- `POST /api/collections/{id}/documents/{document_id}` — Add document to collection.
- `DELETE /api/collections/{id}/documents/{document_id}` — Remove document from collection.

## Analytics & ML (`/api/analytics`)
- `GET /api/analytics/dashboard` — Real DB document/chunk/storage metrics, recent activity, recent searches, and access frequency.
- `GET /api/analytics/categories` — Category distribution and mean classification confidence.
- `GET /api/analytics/clusters?k=auto` — Runs K-Means clustering on document embeddings, returns Cosine Silhouette Score, cluster keywords, and 2D PCA coordinates.
- `GET /api/analytics/knowledge-map?threshold=0.35` — Returns graph nodes and cosine similarity edges.

## System & Automation (`/api/system`, `/api/automation`)
- `GET /api/health` — Liveness check.
- `GET /api/system/status` — Masked LLM configuration, embedding model info, OCR status, and disk usage.
- `PUT /api/system/settings` — Persists LLM provider, API keys (`backend/.env`), thresholds, n8n webhook URL, and UI theme.
- `POST /api/system/test-llm` — Verifies live connectivity with active LLM provider.
- `POST /api/system/load-samples` / `DELETE /api/system/samples` — Load or remove demo `sample_data/` documents.
- `POST /api/system/clear-vault` — Clears all documents, vectors, collections, and chats.
- `POST /api/automation/digest` — Generates a knowledge digest across recent documents and optionally dispatches to configured `N8N_WEBHOOK_URL`.
