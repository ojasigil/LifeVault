"""Pydantic request and response schemas for LifeVault API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class TagOut(BaseModel):
    id: int
    name: str
    source: str = "auto"
    score: float = 1.0


class CollectionRef(BaseModel):
    id: int
    name: str
    color: str


class DocumentOut(BaseModel):
    id: int
    filename: str
    file_type: str
    source_url: str | None = None
    file_size: int
    page_count: int
    chunk_count: int
    summary: str | None = None
    summary_source: str | None = None
    category: str
    category_confidence: float
    upload_date: datetime
    last_accessed_at: datetime | None = None
    access_count: int
    processing_status: str
    error_message: str | None = None
    file_hash: str
    duplicate_of_id: int | None = None
    similarity_score: float | None = None
    is_sample: bool = False
    cluster_id: int | None = None
    cluster_label: str | None = None
    tags: list[TagOut] = Field(default_factory=list)
    collections: list[CollectionRef] = Field(default_factory=list)


class DocumentDetailOut(DocumentOut):
    extracted_text: str


class DocumentUploadResponse(BaseModel):
    document: DocumentOut
    duplicate_detected: bool = False
    duplicate_type: str | None = None
    duplicate_of_filename: str | None = None


class UrlIngestRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)
    title: str | None = Field(default=None, max_length=180)


class NoteCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=180)
    content: str = Field(..., min_length=10)
    category: str | None = None
    tags: list[str] = Field(default_factory=list)


class DocumentTagUpdateRequest(BaseModel):
    tags: list[str] = Field(..., max_length=30)


class DocumentCategoryUpdateRequest(BaseModel):
    category: str


class SimilarDocumentOut(BaseModel):
    document: DocumentOut
    similarity: float


class SemanticSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1000)
    top_k: int = Field(default=8, ge=1, le=30)
    category: str | None = None
    file_type: str | None = None
    collection_id: int | None = None
    min_score: float = Field(default=0.15, ge=0.0, le=1.0)


class SearchChunkHit(BaseModel):
    document_id: int
    filename: str
    file_type: str
    category: str
    page_number: int
    chunk_index: int
    similarity: float
    snippet: str
    is_sample: bool = False


class SearchDocumentHit(BaseModel):
    document: DocumentOut
    best_score: float
    matching_chunks: list[SearchChunkHit]


class SemanticSearchResponse(BaseModel):
    query: str
    latency_ms: float
    total_chunks_searched: int
    documents: list[SearchDocumentHit]
    chunks: list[SearchChunkHit]


class SourceCitation(BaseModel):
    document_id: int
    filename: str
    file_type: str
    page_number: int
    chunk_index: int
    similarity: float
    snippet: str
    is_sample: bool = False


class RagMetadataOut(BaseModel):
    provider: str
    model: str
    llm_configured: bool
    latency_ms: float
    retrieval_latency_ms: float
    retrieved_count: int
    grounded: bool
    warning: str | None = None


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    session_id: int | None = None
    top_k: int | None = Field(default=None, ge=1, le=15)
    category: str | None = None
    collection_id: int | None = None


class ChatMessageOut(BaseModel):
    id: int
    session_id: int
    role: Literal["user", "assistant"]
    message: str
    timestamp: datetime
    sources: list[SourceCitation] = Field(default_factory=list)
    rag_metadata: dict[str, Any] | None = None


class ChatSessionOut(BaseModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int = 0


class ChatSessionDetailOut(ChatSessionOut):
    messages: list[ChatMessageOut] = Field(default_factory=list)


class ChatResponse(BaseModel):
    session_id: int
    session_title: str
    user_message: ChatMessageOut
    assistant_message: ChatMessageOut


class CollectionCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    color: str = Field(default="indigo", max_length=32)


class CollectionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    color: str | None = Field(default=None, max_length=32)


class CollectionOut(BaseModel):
    id: int
    name: str
    description: str
    color: str
    created_at: datetime
    document_count: int = 0
    documents: list[DocumentOut] = Field(default_factory=list)


class ClusterPoint(BaseModel):
    document_id: int
    filename: str
    category: str
    cluster_id: int
    x: float
    y: float
    is_sample: bool = False


class ClusterInfo(BaseModel):
    cluster_id: int
    label: str
    keywords: list[str]
    document_count: int
    documents: list[DocumentOut]


class ClusteringResponse(BaseModel):
    n_clusters: int
    silhouette_score: float | None = None
    total_documents: int
    clusters: list[ClusterInfo]
    points: list[ClusterPoint]
    note: str | None = None


class KnowledgeNode(BaseModel):
    id: int
    label: str
    category: str
    file_type: str
    chunk_count: int
    cluster_id: int | None = None
    is_sample: bool = False


class KnowledgeEdge(BaseModel):
    source: int
    target: int
    similarity: float


class KnowledgeMapResponse(BaseModel):
    nodes: list[KnowledgeNode]
    edges: list[KnowledgeEdge]
    threshold: float


class DashboardAnalyticsOut(BaseModel):
    total_documents: int
    user_documents: int
    sample_documents: int
    indexed_documents: int
    processing_documents: int
    failed_documents: int
    notes_and_urls: int
    total_chunks: int
    total_collections: int
    total_chat_sessions: int
    storage_bytes: dict[str, int]
    categories: list[dict[str, Any]]
    top_tags: list[dict[str, Any]]
    recent_documents: list[DocumentOut]
    frequently_accessed: list[DocumentOut]
    recent_searches: list[dict[str, Any]]
    recent_activity: list[dict[str, Any]]


class SystemStatusOut(BaseModel):
    app_name: str
    app_version: str
    llm_provider: str
    llm_model: str
    llm_configured: bool
    gemini_configured: bool
    gemini_key_masked: str | None = None
    gemini_model: str
    groq_configured: bool
    groq_key_masked: str | None = None
    groq_model: str
    embedding_model: str
    embedding_dimension: int
    embedding_device: str
    embedding_loaded: bool
    ocr_available: bool
    chunk_size: int
    chunk_overlap: int
    default_top_k: int
    duplicate_similarity_threshold: float
    near_duplicate_threshold: float
    n8n_webhook_configured: bool
    enable_scheduled_digest: bool
    digest_interval_hours: int
    database_backend: str
    vector_chunk_count: int
    storage_bytes: dict[str, int]
    theme: str = "dark"
    supported_categories: list[str]
    gemini_models: list[str]
    groq_models: list[str]


class SettingsUpdateRequest(BaseModel):
    llm_provider: Literal["gemini", "groq"] | None = None
    gemini_api_key: str | None = None
    gemini_model: str | None = None
    groq_api_key: str | None = None
    groq_model: str | None = None
    default_top_k: int | None = Field(default=None, ge=1, le=15)
    duplicate_similarity_threshold: float | None = Field(default=None, ge=0.5, le=0.999)
    near_duplicate_threshold: float | None = Field(default=None, ge=0.5, le=0.99)
    n8n_webhook_url: str | None = None
    enable_scheduled_digest: bool | None = None
    digest_interval_hours: int | None = Field(default=None, ge=1, le=720)
    theme: Literal["dark", "light"] | None = None


class ConnectionTestResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: float
    message: str


class DigestResponse(BaseModel):
    generated_at: datetime
    document_count: int
    summary: str
    source: str
    highlights: list[dict[str, Any]]
    webhook_dispatched: bool = False
