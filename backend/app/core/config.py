"""Application configuration and runtime settings management."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE_PATH = BACKEND_DIR / ".env"

SUPPORTED_CATEGORIES = [
    "Academic",
    "Technology",
    "Finance",
    "Personal",
    "Research",
    "Productivity",
    "General",
]

GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
]

GROQ_MODELS = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
]


def mask_secret(secret: str | None) -> str | None:
    """Return a masked representation of a secret without exposing its value."""
    if not secret:
        return None
    cleaned = secret.strip()
    if not cleaned:
        return None
    if len(cleaned) <= 4:
        return "••••"
    return f"••••{cleaned[-4:]}"


class Settings(BaseSettings):
    """Application settings loaded from environment variables and backend/.env."""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "LifeVault"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Storage & Databases
    DATABASE_URL: str = "sqlite:///./lifevault.db"
    CHROMA_PERSIST_DIR: str = "./vector_store"
    CHROMA_COLLECTION_NAME: str = "lifevault_chunks"
    UPLOAD_DIR: str = "./uploads"
    MAX_UPLOAD_SIZE_MB: int = Field(default=25, ge=1, le=200)

    # Embeddings & ML
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"
    CHUNK_SIZE: int = Field(default=800, ge=200, le=4000)
    CHUNK_OVERLAP: int = Field(default=150, ge=0, le=1000)
    DEFAULT_TOP_K: int = Field(default=5, ge=1, le=20)
    DUPLICATE_SIMILARITY_THRESHOLD: float = Field(default=0.92, ge=0.5, le=0.999)
    NEAR_DUPLICATE_THRESHOLD: float = Field(default=0.82, ge=0.5, le=0.99)

    # Generative AI
    LLM_PROVIDER: Literal["gemini", "groq"] = "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    LLM_TIMEOUT_SECONDS: int = Field(default=45, ge=5, le=180)

    # Optional Automation / n8n Webhook
    N8N_WEBHOOK_URL: str = ""
    ENABLE_SCHEDULED_DIGEST: bool = False
    DIGEST_INTERVAL_HOURS: int = Field(default=168, ge=1, le=720)

    def resolve_path(self, raw_path: str) -> Path:
        """Resolve relative storage paths against the backend directory."""
        path = Path(raw_path)
        if path.is_absolute():
            return path
        return (BACKEND_DIR / path).resolve()

    @property
    def upload_path(self) -> Path:
        path = self.resolve_path(self.UPLOAD_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def chroma_path(self) -> Path:
        path = self.resolve_path(self.CHROMA_PERSIST_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def resolved_database_url(self) -> str:
        """Resolve relative sqlite paths against BACKEND_DIR for CWD independence."""
        if self.DATABASE_URL.startswith("sqlite:///./"):
            rel = self.DATABASE_URL.removeprefix("sqlite:///./")
            return f"sqlite:///{(BACKEND_DIR / rel).resolve()}"
        return self.DATABASE_URL

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def active_api_key(self) -> str:
        if self.LLM_PROVIDER == "groq":
            return self.GROQ_API_KEY.strip()
        return self.GEMINI_API_KEY.strip()

    @property
    def active_model(self) -> str:
        if self.LLM_PROVIDER == "groq":
            return self.GROQ_MODEL.strip() or "openai/gpt-oss-120b"
        return self.GEMINI_MODEL.strip() or "gemini-2.5-flash"

    @property
    def is_llm_configured(self) -> bool:
        return bool(self.active_api_key)


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()


def reload_settings() -> Settings:
    """Clear settings cache and reload from environment/.env."""
    get_settings.cache_clear()
    return get_settings()


def persist_env_updates(updates: dict[str, str]) -> Settings:
    """Safely update backend/.env with allowed keys and reload Settings."""
    existing_lines: list[str] = []
    if ENV_FILE_PATH.exists():
        existing_lines = ENV_FILE_PATH.read_text(encoding="utf-8").splitlines()
    elif (BACKEND_DIR / ".env.example").exists():
        existing_lines = (BACKEND_DIR / ".env.example").read_text(encoding="utf-8").splitlines()

    remaining = dict(updates)
    new_lines: list[str] = []

    for line in existing_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue
        key = line.split("=", 1)[0].strip()
        if key in remaining:
            val = remaining.pop(key)
            # Sanitize newlines to prevent env injection
            safe_val = str(val).replace("\n", "").replace("\r", "").strip()
            new_lines.append(f"{key}={safe_val}")
            os.environ[key] = safe_val
        else:
            new_lines.append(line)

    for key, val in remaining.items():
        safe_val = str(val).replace("\n", "").replace("\r", "").strip()
        new_lines.append(f"{key}={safe_val}")
        os.environ[key] = safe_val

    ENV_FILE_PATH.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_FILE_PATH, 0o600)
    except OSError:
        pass

    return reload_settings()
