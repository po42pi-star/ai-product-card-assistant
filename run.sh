#!/bin/sh
set -eu

cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi

if [ ! -f .venv/.studio-requirements ] || ! cmp -s requirements.txt .venv/.studio-requirements; then
  .venv/bin/python -m pip install -r requirements.txt
  cp requirements.txt .venv/.studio-requirements
fi
if [ ! -f frontend/node_modules/.studio-lock ] || ! cmp -s frontend/package-lock.json frontend/node_modules/.studio-lock; then
  npm --prefix frontend ci --no-audit --no-fund
  cp frontend/package-lock.json frontend/node_modules/.studio-lock
fi

npm --prefix frontend run build
echo "Студия товара: http://127.0.0.1:8000 (остановка: Ctrl+C)"
exec .venv/bin/python -m uvicorn server.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log
