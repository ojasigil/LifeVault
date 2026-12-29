"""Security helpers for safe filenames, upload validation, SSRF checks, and prompt hygiene."""

from __future__ import annotations

import hashlib
import ipaddress
import re
import socket
import uuid
from pathlib import Path
from urllib.parse import urlparse

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".txt": "txt",
    ".md": "md",
    ".markdown": "md",
    ".csv": "txt",
    ".json": "txt",
    ".png": "image",
    ".jpg": "image",
    ".jpeg": "image",
    ".webp": "image",
}

_FILENAME_CLEAN_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(filename: str) -> str:
    """Sanitize an uploaded filename to prevent path traversal or unsafe characters."""
    base = Path(filename or "untitled.txt").name
    cleaned = _FILENAME_CLEAN_RE.sub("_", base).strip("._")
    if not cleaned:
        cleaned = "document.txt"
    return cleaned[:180]


def make_stored_filename(sanitized_name: str) -> str:
    """Generate a unique collision-free filename for disk storage."""
    suffix = Path(sanitized_name).suffix.lower()
    stem = Path(sanitized_name).stem[:60]
    token = uuid.uuid4().hex[:12]
    return f"{token}_{stem}{suffix}"


def detect_file_type(filename: str) -> str | None:
    """Return canonical file type for allowed extensions or None if unsupported."""
    ext = Path(filename).suffix.lower()
    return ALLOWED_EXTENSIONS.get(ext)


def compute_sha256(data: bytes) -> str:
    """Compute hex SHA-256 hash of raw bytes."""
    return hashlib.sha256(data).hexdigest()


def ensure_within_directory(base_dir: Path, target_path: Path) -> Path:
    """Verify resolved target_path lies inside base_dir."""
    resolved_base = base_dir.resolve()
    resolved_target = target_path.resolve()
    if resolved_base not in resolved_target.parents and resolved_target != resolved_base:
        raise ValueError("Resolved path escapes storage directory.")
    return resolved_target


def validate_public_url(url: str) -> str:
    """Validate an HTTP/HTTPS URL and reject loopback, private, or link-local hosts (SSRF protection)."""
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Only http and https URLs are supported.")
    if not parsed.hostname:
        raise ValueError("Invalid URL: missing hostname.")

    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "127.0.0.1", "::1", "0.0.0.0"}:
        raise ValueError("Local and loopback URLs are not allowed for ingestion.")

    try:
        addr_info = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve hostname '{hostname}'.") from exc

    for item in addr_info:
        ip_str = item[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError("Private, loopback, or reserved network addresses are not permitted.")

    return parsed.geturl()


def sanitize_prompt_context(text: str) -> str:
    """Neutralize common delimiter-breaking patterns inside untrusted document excerpts."""
    return text.replace("</retrieved_document>", "[/retrieved_document]").replace(
        "<retrieved_document", "[retrieved_document"
    )
