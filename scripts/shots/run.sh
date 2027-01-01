#!/usr/bin/env bash
# Build the web app, serve the static export, shoot scenes with Playwright.
# Usage (from the repo root): bash scripts/shots/run.sh [scene,scene,...]
# SHOTS_SITE=docs shoots the docs site (apps/fumadocs) instead of the app.
# SHOTS_BUILT=1 takes the export that is in the app's out folder already.
# SHOTS_BASE=https://... shoots a running site: nothing is built or served.
# SHOTS_PART=2/4 shoots the second of four shares.
set -euo pipefail
SCENES="${1:-all}"
PORT="${SHOTS_PORT:-4173}"
SITE="${SHOTS_SITE:-app}"
BASE="${SHOTS_BASE:-}"
APP="apps/web"
if [ "$SITE" = "docs" ]; then
	APP="apps/fumadocs"
fi

bun install --frozen-lockfile
if [ -z "$BASE" ] && [ -z "${SHOTS_BUILT:-}" ]; then
	(cd "$APP" && bun run build)
fi
bunx playwright install chromium

if [ -z "$BASE" ]; then
	BASE="http://127.0.0.1:$PORT"
	bun scripts/shots/serve.ts "$APP/out" "$PORT" &
	SERVER=$!
	trap 'kill $SERVER 2>/dev/null || true' EXIT
	for _ in $(seq 1 50); do
		curl -sf "$BASE/" >/dev/null && break
		sleep 0.2
	done
fi

bun scripts/shots/shoot.ts --base "$BASE" --site "$SITE" --scenes "$SCENES" --part "${SHOTS_PART:-1/1}"
