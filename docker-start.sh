#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .env ]; then
    echo "Create .env from .env.example and configure production credentials first."
    exit 1
fi
docker compose version >/dev/null
docker compose config --quiet
docker compose up --build --wait --wait-timeout 600
docker compose ps
