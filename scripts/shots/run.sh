#!/usr/bin/env bash
# Build the web app, serve the static export, shoot scenes with Playwright.
# Usage (from the repo root): bash scripts/shots/run.sh [scene,scene,...]
set -euo pipefail
SCENES="${1:-all}"
PORT="${SHOTS_PORT:-4173}"

bun install --frozen-lockfile
(cd apps/web && bun run build)
bunx playwright install chromium

bun scripts/shots/serve.ts apps/web/out "$PORT" &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
	curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break
	sleep 0.2
done

bun scripts/shots/shoot.ts --base "http://127.0.0.1:$PORT" --scenes "$SCENES"
