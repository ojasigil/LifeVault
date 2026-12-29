"""FastAPI entrypoint for LifeVault backend."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import analytics, assistant, collections, documents, search, system
from app.core.config import get_settings
from app.database.session import SessionLocal, init_db
from app.ml.embeddings import get_embedding_service
from app.services.vector_store import get_vector_store

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("lifevault.main")


async def _scheduled_digest_loop() -> None:
    """Optional lightweight background loop for periodic knowledge digest generation."""
    while True:
        settings = get_settings()
        interval_sec = max(3600, settings.DIGEST_INTERVAL_HOURS * 3600)
        await asyncio.sleep(interval_sec)
        if not get_settings().ENABLE_SCHEDULED_DIGEST:
            continue
        try:
            db = SessionLocal()
            try:
                system.generate_knowledge_digest(db=db)
            except Exception as exc:
                logger.info("Scheduled digest skipped: %s", exc)
            finally:
                db.close()
        except Exception as exc:
            logger.warning("Scheduled digest loop error: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite schema, persistent ChromaDB store, model warmup, and optional scheduler."""
    init_db()
    get_vector_store()
    warmup_task = asyncio.create_task(asyncio.to_thread(get_embedding_service().warmup))
    task = asyncio.create_task(_scheduled_digest_loop())
    logger.info("LifeVault backend initialized.")
    try:
        yield
    finally:
        task.cancel()
        warmup_task.cancel()
        for bg in (task, warmup_task):
            try:
                await bg
            except asyncio.CancelledError:
                pass


settings = get_settings()
app = FastAPI(
    title="LifeVault API",
    description="AI-Powered Personal Knowledge Management and Retrieval System (RAG + ML + Vector Search)",
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(documents.router)
app.include_router(search.router)
app.include_router(assistant.router)
app.include_router(collections.router)
app.include_router(analytics.router)
app.include_router(system.router)


@app.get("/")
def root() -> dict[str, str]:
    return {
        "name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "docs": "/docs",
        "health": "/api/health",
    }
