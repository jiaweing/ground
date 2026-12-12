// `docs/format.md` at the repo root is the one source of the workspace format
// (the code links to it). Publish it as the docs page `/docs/format`, so the
// site never holds a second copy that drifts.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const spec = readFileSync(join(root, "..", "..", "docs", "format.md"), "utf8");

// The page title comes from the front matter, so drop the file's own heading.
const body = spec.replace(/^# .*\r?\n+/, "");

const page = `---
title: Folder format
description: How a Ground workspace is laid out as Markdown files, and how it stays compatible with Obsidian.
---

<!-- Generated from docs/format.md by scripts/sync-format.mjs. Edit that file. -->

${body}`;

writeFileSync(join(root, "content", "docs", "format.md"), page);
