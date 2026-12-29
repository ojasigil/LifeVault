#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

echo "==> LifeVault Setup Starting..."

# 1. Backend Python environment
if command -v uv >/dev/null 2>&1; then
  echo "==> Creating Python 3.12 virtual environment with uv..."
  uv venv --python 3.12 --seed "$BACKEND_DIR/.venv"
  echo "==> Installing PyTorch (CPU build for fast setup; pass --cuda for GPU wheels)..."
  if [ "${1:-}" = "--cuda" ]; then
    uv pip install --python "$BACKEND_DIR/.venv/bin/python" -r "$BACKEND_DIR/requirements.txt"
  else
    uv pip install --python "$BACKEND_DIR/.venv/bin/python" --index-url https://download.pytorch.org/whl/cpu torch
    echo "==> Installing remaining Python dependencies..."
    uv pip install --python "$BACKEND_DIR/.venv/bin/python" -r "$BACKEND_DIR/requirements.txt"
  fi
else
  echo "==> Creating Python virtual environment with python3 -m venv..."
  python3 -m venv "$BACKEND_DIR/.venv"
  "$BACKEND_DIR/.venv/bin/pip" install --upgrade pip
  if [ "${1:-}" != "--cuda" ]; then
    "$BACKEND_DIR/.venv/bin/pip" install --index-url https://download.pytorch.org/whl/cpu torch
  fi
  "$BACKEND_DIR/.venv/bin/pip" install -r "$BACKEND_DIR/requirements.txt"
fi

# 2. Backend .env bootstrap
if [ ! -f "$BACKEND_DIR/.env" ]; then
  cp "$BACKEND_DIR/.env.example" "$BACKEND_DIR/.env"
  chmod 600 "$BACKEND_DIR/.env" || true
  echo "==> Created backend/.env from .env.example (edit to add GEMINI_API_KEY or GROQ_API_KEY, or configure in Settings UI)."
fi

# 3. Frontend dependencies
echo "==> Installing frontend npm packages..."
(cd "$FRONTEND_DIR" && npm install)

echo ""
echo "✅ LifeVault setup complete!"
echo "   Run './start.sh' to launch both backend (http://localhost:8000) and frontend (http://localhost:5173)."
