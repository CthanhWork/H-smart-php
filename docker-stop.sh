#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# Keep production database, uploads, secrets and TLS certificates.
docker compose down
