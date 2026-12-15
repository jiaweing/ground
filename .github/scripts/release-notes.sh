#!/usr/bin/env bash
# Prints the notes of a release: what Ground is, a link to each installer the
# Release workflow uploads, and the commits since the release before it.
# Run in a full clone (the commit list needs the history).
#   release-notes.sh <owner/repo> <tag, e.g. v0.2.1>
set -euo pipefail

repo="${1:?owner/repo}"
tag="${2:?tag}"
version="${tag#v}"
base="https://github.com/${repo}/releases/download/${tag}"

link() { # link <file> [label]
  echo "[${2:-$1}](${base}/$1)"
}

cat <<NOTES
Ground is a notes app where every page is a plain Markdown file in a folder you own.

## Downloads

| System | File |
|--------|------|
| Windows 10 and 11 | $(link "Ground_${version}_x64-setup.exe") or $(link "Ground_${version}_x64_en-US.msi" ".msi") |
| macOS 11 and later, Apple silicon and Intel | $(link "Ground_${version}_universal.dmg") |
| Linux | $(link "Ground_${version}_amd64.AppImage" ".AppImage"), $(link "Ground_${version}_amd64.deb" ".deb") or $(link "Ground-${version}-1.x86_64.rpm" ".rpm") |
| Android 7 and later | $(link "Ground_${version}_android.apk") |

First start and updates: https://docs-ground.amajor.ai/docs/download

The \`ground\` command and MCP server for AI agents are the \`ground-*\` files, one per system. Setup: https://docs-ground.amajor.ai/docs/agents

Each installer has a \`.sha256\` file next to it.
NOTES

previous="$(git describe --tags --abbrev=0 "${tag}^" 2>/dev/null || true)"
if [ -n "$previous" ]; then
  echo ""
  echo "## Changes since ${previous}"
  echo ""
  git log "${previous}..${tag}" --no-merges --pretty=format:"- %s ([%h](https://github.com/${repo}/commit/%H))"
  echo ""
  echo ""
  echo "Full list: https://github.com/${repo}/compare/${previous}...${tag}"
fi
