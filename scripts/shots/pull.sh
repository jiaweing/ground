#!/usr/bin/env bash
# Decode the PNGs a shots job printed into its log.
# Usage: bash scripts/shots/pull.sh <log> <out dir>
set -euo pipefail
log="$1"
out="$2"
mkdir -p "$out"
tr -d '\r' <"$log" | awk -v out="$out" '
	/^@@SHOT-BEGIN / { name = $2; file = out "/" name ".b64"; printf "" > file; on = 1; next }
	/^@@SHOT-END / { close(file); on = 0; next }
	on { print >> file }
'
shopt -s nullglob
for f in "$out"/*.b64; do
	base64 -d "$f" >"${f%.b64}"
	rm "$f"
	echo "${f%.b64}"
done
