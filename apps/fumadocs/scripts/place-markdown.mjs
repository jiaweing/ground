// The Markdown copy of each page is built under `out/llms.mdx/`, because a
// static export has no rewrites. Copy it next to the page, so `/docs.md` and
// the links in `/llms.txt` work as plain files.
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dirname, "..", "out");
const built = join(out, "llms.mdx");

if (!existsSync(built)) {
	throw new Error(`${built} is missing: run \`next build\` first.`);
}

cpSync(built, out, { recursive: true });
