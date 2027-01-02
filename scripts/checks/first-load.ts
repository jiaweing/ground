/**
 * The web app's first load JS stays under its budget (docs/plan.md,
 * Performance). Needs the static export in apps/web/out.
 * Usage: bun scripts/checks/first-load.ts
 */
import { join } from "node:path";
import { file, gzipSync } from "bun";

const OUT = join(import.meta.dir, "../../apps/web/out");
const BUDGET_KB = 300;
/** Scripts the page starts with. `noModule` ones are for browsers too old to run the app. */
const TAG = /<script\b(?![^>]*\bnomodule\b)[^>]*\bsrc="([^"]+\.js)[^"]*"/gi;
/** The ones the page adds after the first paint (scripts/paint-first.mjs). */
const LISTED = /\["(\/_next\/static\/chunks\/[^"]+\.js)"/g;

const html = await file(join(OUT, "index.html")).text();
const paths = new Set(
	[...html.matchAll(TAG), ...html.matchAll(LISTED)].map((match) => match[1])
);
const sizes = await Promise.all(
	[...paths].map(async (path) => {
		const bytes = await file(join(OUT, path ?? "")).bytes();
		return gzipSync(bytes).length;
	})
);
const total = Math.round(sizes.reduce((sum, size) => sum + size, 0) / 1000);

if (paths.size === 0 || total > BUDGET_KB) {
	throw new Error(
		`First load JS is ${total} kB gzip in ${paths.size} files. The budget is ${BUDGET_KB} kB: import what the first page does not need in components/app-parts.ts.`
	);
}
console.log(`First load JS ${total} kB gzip, budget ${BUDGET_KB} kB`);
