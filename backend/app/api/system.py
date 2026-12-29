"""System status, configuration, sample dataset management, and automation digest endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.api.analytics import compute_storage_bytes
from app.core.config import (
    GEMINI_MODELS,
    GROQ_MODELS,
    SUPPORTED_CATEGORIES,
    get_settings,
    mask_secret,
    persist_env_updates,
)
from app.database.session import get_db
from app.document_processing.extractors import is_ocr_available
from app.ml.embeddings import get_embedding_service
from app.models.entities import (
    ActivityLog,
    ChatSession,
    Collection,
    Document,
    SearchHistory,
    Tag,
    UserPreference,
)
from app.schemas.schemas import (
    ConnectionTestResponse,
    DigestResponse,
    SettingsUpdateRequest,
    SystemStatusOut,
)
from app.services.ingestion import log_activity
from app.services.llm_service import LLMError, LLMService
from app.services.sample_loader import clear_sample_documents, load_sample_documents
from app.services.vector_store import get_vector_store

router = APIRouter(tags=["System & Automation"])


def _get_pref(db: Session, key: str, default: str) -> str:
    pref = db.query(UserPreference).filter(UserPreference.key == key).first()
    return pref.value if pref else default


@router.get("/api/health")
def health_check() -> dict[str, str]:
    """Liveness endpoint."""
    settings = get_settings()
    return {"status": "ok", "app": settings.APP_NAME, "version": settings.APP_VERSION}


@router.get("/api/system/status", response_model=SystemStatusOut)
def get_system_status(db: Session = Depends(get_db)) -> SystemStatusOut:
    """Return runtime configuration, masked key flags, ML model info, and storage metrics."""
    settings = get_settings()
    embed_info = get_embedding_service().info()
    theme = _get_pref(db, "theme", "dark")

    return SystemStatusOut(
        app_name=settings.APP_NAME,
        app_version=settings.APP_VERSION,
        llm_provider=settings.LLM_PROVIDER,
        llm_model=settings.active_model,
        llm_configured=settings.is_llm_configured,
        gemini_configured=bool(settings.GEMINI_API_KEY.strip()),
        gemini_key_masked=mask_secret(settings.GEMINI_API_KEY),
        gemini_model=settings.GEMINI_MODEL,
        groq_configured=bool(settings.GROQ_API_KEY.strip()),
        groq_key_masked=mask_secret(settings.GROQ_API_KEY),
        groq_model=settings.GROQ_MODEL,
        embedding_model=str(embed_info["model_name"]),
        embedding_dimension=int(embed_info["dimension"]),  # type: ignore[arg-type]
        embedding_device=str(embed_info["device"]),
        embedding_loaded=bool(embed_info["loaded"]),
        ocr_available=is_ocr_available(),
        chunk_size=settings.CHUNK_SIZE,
        chunk_overlap=settings.CHUNK_OVERLAP,
        default_top_k=settings.DEFAULT_TOP_K,
        duplicate_similarity_threshold=settings.DUPLICATE_SIMILARITY_THRESHOLD,
        near_duplicate_threshold=settings.NEAR_DUPLICATE_THRESHOLD,
        n8n_webhook_configured=bool(settings.N8N_WEBHOOK_URL.strip()),
        enable_scheduled_digest=settings.ENABLE_SCHEDULED_DIGEST,
        digest_interval_hours=settings.DIGEST_INTERVAL_HOURS,
        database_backend="sqlite" if settings.resolved_database_url.startswith("sqlite") else "postgresql",
        vector_chunk_count=get_vector_store().count_chunks(),
        storage_bytes=compute_storage_bytes(),
        theme=theme,
        supported_categories=SUPPORTED_CATEGORIES,
        gemini_models=GEMINI_MODELS,
        groq_models=GROQ_MODELS,
    )


@router.put("/api/system/settings", response_model=SystemStatusOut)
def update_system_settings(payload: SettingsUpdateRequest, db: Session = Depends(get_db)) -> SystemStatusOut:
    """Update LLM provider, API keys (persisted safely in backend/.env), and preferences."""
    updates: dict[str, str] = {}
    if payload.llm_provider is not None:
        updates["LLM_PROVIDER"] = payload.llm_provider
    if payload.gemini_api_key is not None:
        updates["GEMINI_API_KEY"] = payload.gemini_api_key.strip()
    if payload.gemini_model is not None:
        updates["GEMINI_MODEL"] = payload.gemini_model.strip()
    if payload.groq_api_key is not None:
        updates["GROQ_API_KEY"] = payload.groq_api_key.strip()
    if payload.groq_model is not None:
        updates["GROQ_MODEL"] = payload.groq_model.strip()
    if payload.default_top_k is not None:
        updates["DEFAULT_TOP_K"] = str(payload.default_top_k)
    if payload.duplicate_similarity_threshold is not None:
        updates["DUPLICATE_SIMILARITY_THRESHOLD"] = str(payload.duplicate_similarity_threshold)
    if payload.near_duplicate_threshold is not None:
        updates["NEAR_DUPLICATE_THRESHOLD"] = str(payload.near_duplicate_threshold)
    if payload.n8n_webhook_url is not None:
        updates["N8N_WEBHOOK_URL"] = payload.n8n_webhook_url.strip()
    if payload.enable_scheduled_digest is not None:
        updates["ENABLE_SCHEDULED_DIGEST"] = "true" if payload.enable_scheduled_digest else "false"
    if payload.digest_interval_hours is not None:
        updates["DIGEST_INTERVAL_HOURS"] = str(payload.digest_interval_hours)

    if updates:
        persist_env_updates(updates)

    if payload.theme is not None:
        pref = db.query(UserPreference).filter(UserPreference.key == "theme").first()
        if not pref:
            pref = UserPreference(key="theme", value=payload.theme)
            db.add(pref)
        else:
            pref.value = payload.theme
            pref.updated_at = datetime.now(timezone.utc)
        db.commit()

    return get_system_status(db=db)


@router.post("/api/system/test-llm", response_model=ConnectionTestResponse)
def test_llm_connection() -> ConnectionTestResponse:
    """Test active LLM provider credentials with a live minimal request."""
    settings = get_settings()
    if not settings.is_llm_configured:
        return ConnectionTestResponse(
            ok=False,
            provider=settings.LLM_PROVIDER,
            model=settings.active_model,
            latency_ms=0.0,
            message=f"No API key configured for provider '{settings.LLM_PROVIDER}'.",
        )

    llm = LLMService(settings)
    try:
        res = llm.test_connection()
        return ConnectionTestResponse(
            ok=True,
            provider=res.provider,
            model=res.model,
            latency_ms=res.latency_ms,
            message=f"Connected successfully to {res.provider} ({res.model}) in {res.latency_ms} ms.",
        )
    except LLMError as exc:
        return ConnectionTestResponse(
            ok=False,
            provider=settings.LLM_PROVIDER,
            model=settings.active_model,
            latency_ms=0.0,
            message=str(exc),
        )


@router.post("/api/system/load-samples")
def load_samples_endpoint(db: Session = Depends(get_db)) -> dict[str, int]:
    """Load curated sample documents into LifeVault marked clearly as sample data."""
    stats = load_sample_documents(db)
    return stats


@router.delete("/api/system/samples")
def clear_samples_endpoint(db: Session = Depends(get_db)) -> dict[str, int]:
    """Remove only sample demonstration documents without affecting user uploads."""
    removed = clear_sample_documents(db)
    return {"removed": removed}


@router.post("/api/system/clear-vault")
def clear_entire_vault(db: Session = Depends(get_db)) -> dict[str, bool]:
    """Clear all documents, vectors, tags, collections, chat sessions, and search history."""
    settings = get_settings()
    get_vector_store().clear_all()

    for doc in db.query(Document).all():
        try:
            p = Path(doc.file_path)
            if p.exists() and p.is_file():
                p.unlink()
        except OSError:
            pass

    db.query(ChatSession).delete()
    db.query(Collection).delete()
    db.query(Document).delete()
    db.query(Tag).delete()
    db.query(SearchHistory).delete()
    db.query(ActivityLog).delete()
    db.commit()

    # Clean leftover files in upload directory except .gitkeep
    for file in settings.upload_path.iterdir():
        if file.is_file() and file.name != ".gitkeep":
            try:
                file.unlink()
            except OSError:
                pass

    return {"cleared": True}


@router.post("/api/automation/digest", response_model=DigestResponse)
def generate_knowledge_digest(db: Session = Depends(get_db)) -> DigestResponse:
    """Generate a knowledge digest across recent indexed documents and optionally notify n8n."""
    settings = get_settings()
    docs = (
        db.query(Document)
        .filter(Document.processing_status == "indexed")
        .order_by(desc(Document.upload_date))
        .limit(10)
        .all()
    )
    if not docs:
        raise HTTPException(status_code=400, detail="No indexed documents available to summarize into a digest.")

    highlights = [
        {
            "document_id": d.id,
            "filename": d.filename,
            "category": d.category,
            "summary": d.summary or "",
            "is_sample": d.is_sample,
        }
        for d in docs
    ]

    summary_text = ""
    source = "extractive"
    if settings.is_llm_configured:
        try:
            llm = LLMService(settings)
            bullets = "\n".join(f"- {d.filename} [{d.category}]: {d.summary or d.extracted_text[:400]}" for d in docs)
            res = llm.generate_chat(
                system_prompt="Create a concise, structured Knowledge Digest highlighting themes and key takeaways across the user's recent documents.",
                messages=[{"role": "user", "content": f"Recent vault documents:\n{bullets}"}],
                temperature=0.2,
            )
            summary_text = res.text
            source = "llm"
        except LLMError:
            pass

    if not summary_text:
        lines = [
            f"• **{d.filename}** ({d.category}): {d.summary or 'Indexed and searchable.'}"
            for d in docs
        ]
        summary_text = "Recent Knowledge Digest (local extractive synthesis):\n\n" + "\n".join(lines)

    webhook_sent = False
    if settings.N8N_WEBHOOK_URL.strip():
        try:
            with httpx.Client(timeout=5.0) as client:
                resp = client.post(
                    settings.N8N_WEBHOOK_URL.strip(),
                    json={
                        "event": "knowledge.digest",
                        "generated_at": datetime.now(timezone.utc).isoformat(),
                        "document_count": len(docs),
                        "digest": summary_text,
                        "highlights": highlights,
                    },
                )
                webhook_sent = 200 <= resp.status_code < 300
        except Exception:
            webhook_sent = False

    log_activity(db, action="digest", description=f"Generated knowledge digest across {len(docs)} documents")
    db.commit()

    return DigestResponse(
        generated_at=datetime.now(timezone.utc),
        document_count=len(docs),
        summary=summary_text,
        source=source,
        highlights=highlights,
        webhook_dispatched=webhook_sent,
    )
