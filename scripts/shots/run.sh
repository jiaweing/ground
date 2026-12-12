#!/usr/bin/env bash
# Build the web app, serve the static export, shoot scenes with Playwright.
# Usage (from the repo root): bash scripts/shots/run.sh [scene,scene,...]
# SHOTS_SITE=docs shoots the docs site (apps/fumadocs) instead of the app.
set -euo pipefail
SCENES="${1:-all}"
PORT="${SHOTS_PORT:-4173}"
SITE="${SHOTS_SITE:-app}"
APP="apps/web"
if [ "$SITE" = "docs" ]; then
	APP="apps/fumadocs"
fi

bun install --frozen-lockfile
(cd "$APP" && bun run build)
bunx playwright install chromium

bun scripts/shots/serve.ts "$APP/out" "$PORT" &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
	curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break
	sleep 0.2
done

bun scripts/shots/shoot.ts --base "http://127.0.0.1:$PORT" --site "$SITE" --scenes "$SCENES"
