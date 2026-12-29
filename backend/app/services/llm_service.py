"""Modular LLM provider interface supporting Google Gemini and Groq APIs."""

from __future__ import annotations

import json
import re
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings, get_settings


class LLMError(Exception):
    """Base exception for LLM provider failures."""


class LLMNotConfiguredError(LLMError):
    """Raised when no API key is configured for the selected provider."""


class LLMAuthError(LLMError):
    """Raised when the provider rejects the API key."""


class LLMRateLimitError(LLMError):
    """Raised on HTTP 429 / quota exhaustion."""


class LLMResponseError(LLMError):
    """Raised on malformed, empty, or upstream error responses."""


@dataclass(slots=True)
class LLMResult:
    """Normalized response from any LLM provider."""

    text: str
    provider: str
    model: str
    latency_ms: float


class BaseLLMProvider(ABC):
    """Abstract base class for pluggable LLM providers."""

    provider_name: str

    @abstractmethod
    def generate(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        json_mode: bool = False,
    ) -> LLMResult:
        """Send a multi-turn prompt and return normalized LLMResult."""


class GeminiProvider(BaseLLMProvider):
    """Google Gemini REST API client (generativelanguage.googleapis.com)."""

    provider_name = "gemini"

    def __init__(self, api_key: str, model: str, timeout: int = 45) -> None:
        self.api_key = api_key.strip()
        self.model = model.strip() or "gemini-2.5-flash"
        self.timeout = timeout

    def generate(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        json_mode: bool = False,
    ) -> LLMResult:
        if not self.api_key:
            raise LLMNotConfiguredError("Gemini API key is not configured.")

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        contents = []
        for msg in messages:
            role = "model" if msg["role"] == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": msg["content"]}]})

        generation_config: dict[str, Any] = {"temperature": temperature}
        if json_mode:
            generation_config["responseMimeType"] = "application/json"

        payload: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": generation_config,
        }

        t0 = time.perf_counter()
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.post(url, params={"key": self.api_key}, json=payload)
        except httpx.TimeoutException as exc:
            raise LLMResponseError("Gemini request timed out.") from exc
        except httpx.HTTPError as exc:
            raise LLMResponseError(f"Network error contacting Gemini API: {exc}") from exc

        latency = round((time.perf_counter() - t0) * 1000, 1)
        _raise_for_status(resp, "Gemini")

        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise LLMResponseError("Gemini returned no candidates (possibly filtered or empty).")

        parts = (candidates[0].get("content") or {}).get("parts") or []
        text = "".join(str(p.get("text", "")) for p in parts).strip()
        if not text:
            raise LLMResponseError("Gemini returned an empty text response.")

        return LLMResult(text=text, provider=self.provider_name, model=self.model, latency_ms=latency)


class GroqProvider(BaseLLMProvider):
    """Groq OpenAI-compatible REST API client."""

    provider_name = "groq"

    def __init__(self, api_key: str, model: str, timeout: int = 45) -> None:
        self.api_key = api_key.strip()
        self.model = model.strip() or "openai/gpt-oss-120b"
        self.timeout = timeout

    def generate(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        json_mode: bool = False,
    ) -> LLMResult:
        if not self.api_key:
            raise LLMNotConfiguredError("Groq API key is not configured.")

        url = "https://api.groq.com/openai/v1/chat/completions"
        api_messages = [{"role": "system", "content": system_prompt}]
        for msg in messages:
            role = "assistant" if msg["role"] == "assistant" else "user"
            api_messages.append({"role": role, "content": msg["content"]})

        payload: dict[str, Any] = {
            "model": self.model,
            "messages": api_messages,
            "temperature": temperature,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        t0 = time.perf_counter()
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            raise LLMResponseError("Groq request timed out.") from exc
        except httpx.HTTPError as exc:
            raise LLMResponseError(f"Network error contacting Groq API: {exc}") from exc

        latency = round((time.perf_counter() - t0) * 1000, 1)
        _raise_for_status(resp, "Groq")

        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise LLMResponseError("Groq returned no completion choices.")
        text = ((choices[0].get("message") or {}).get("content") or "").strip()
        if not text:
            raise LLMResponseError("Groq returned an empty response.")

        return LLMResult(text=text, provider=self.provider_name, model=self.model, latency_ms=latency)


def _raise_for_status(resp: httpx.Response, label: str) -> None:
    if resp.status_code == 200:
        return
    detail = ""
    try:
        err_json = resp.json()
        detail = str(err_json.get("error", {}).get("message") or err_json)
    except Exception:
        detail = resp.text[:300]

    if resp.status_code in (401, 403):
        raise LLMAuthError(f"{label} authentication failed ({resp.status_code}): {detail}")
    if resp.status_code == 429:
        raise LLMRateLimitError(f"{label} rate limit exceeded: {detail}")
    raise LLMResponseError(f"{label} API error ({resp.status_code}): {detail}")


class LLMService:
    """High-level LLM orchestration service delegating to active provider."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def _get_provider(self) -> BaseLLMProvider:
        if self.settings.LLM_PROVIDER == "groq":
            return GroqProvider(
                api_key=self.settings.GROQ_API_KEY,
                model=self.settings.GROQ_MODEL,
                timeout=self.settings.LLM_TIMEOUT_SECONDS,
            )
        return GeminiProvider(
            api_key=self.settings.GEMINI_API_KEY,
            model=self.settings.GEMINI_MODEL,
            timeout=self.settings.LLM_TIMEOUT_SECONDS,
        )

    def generate_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
    ) -> LLMResult:
        provider = self._get_provider()
        return provider.generate(system_prompt=system_prompt, messages=messages, temperature=temperature)

    def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.1,
    ) -> tuple[dict[str, Any], LLMResult]:
        provider = self._get_provider()
        res = provider.generate(
            system_prompt=system_prompt,
            messages=[{"role": "user", "content": user_prompt}],
            temperature=temperature,
            json_mode=True,
        )
        raw = res.text.strip()
        if raw.startswith("```"):
            raw = raw.strip("`")
            if raw.startswith("json"):
                raw = raw[4:].strip()
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise LLMResponseError(f"LLM did not return valid JSON: {exc}") from exc
        if not isinstance(parsed, dict):
            raise LLMResponseError("LLM JSON response must be an object.")
        return parsed, res

    def summarize_document(self, filename: str, text: str) -> tuple[str, list[str]]:
        """Generate a structured summary and suggested tags for a document."""
        excerpt = text[:9000]
        system = (
            "You are LifeVault's document analysis engine. Summarize the provided document accurately "
            "using only facts present in the text. Return strict JSON with keys: "
            '"summary" (2-4 concise sentences) and "tags" (array of 3-5 lowercase topic tags).'
        )
        user = f"Filename: {filename}\n\nDocument excerpt:\n{excerpt}"
        data, _ = self.generate_json(system_prompt=system, user_prompt=user, temperature=0.1)
        summary = str(data.get("summary") or "").strip()
        raw_tags = data.get("tags") or []
        tags = [str(t).strip().lower() for t in raw_tags if str(t).strip()][:5]
        return summary, tags

    def test_connection(self) -> LLMResult:
        """Perform a minimal live API check against the active provider."""
        provider = self._get_provider()
        return provider.generate(
            system_prompt="Reply with exactly: OK",
            messages=[{"role": "user", "content": "Health check"}],
            temperature=0.0,
        )


def build_extractive_summary(text: str, max_sentences: int = 3) -> str:
    """Create a deterministic local extractive summary when no LLM key is configured."""
    stripped = re.sub(r"\[Page \d+\]\s*", "", text or "")
    stripped = re.sub(r"(?m)^#{1,6}\s+", "", stripped)
    cleaned = " ".join(stripped.split())
    if not cleaned:
        return "No textual content extracted."
    # Split on sentence boundaries conservatively
    parts = [p.strip() for p in cleaned.replace("\n", " ").split(". ") if len(p.strip()) > 25]
    if not parts:
        return cleaned[:320] + ("..." if len(cleaned) > 320 else "")
    selected = ". ".join(parts[:max_sentences]).strip()
    if not selected.endswith("."):
        selected += "."
    if len(selected) > 480:
        selected = selected[:477].rstrip() + "..."
    return selected
