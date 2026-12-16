/**
 * Copies what PDF.js reads while it draws (character maps, the standard fonts,
 * colour profiles and image decoders) to public/pdf, so PDFs open offline.
 */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(
	createRequire(import.meta.url).resolve("pdfjs-dist/package.json")
);
const target = fileURLToPath(new URL("../public/pdf/", import.meta.url));

rmSync(target, { force: true, recursive: true });
mkdirSync(target, { recursive: true });
for (const folder of ["cmaps", "iccs", "standard_fonts", "wasm"]) {
	cpSync(join(root, folder), join(target, folder), {
		// Ground runs no scripts inside a PDF.
		filter: (source) => !basename(source).startsWith("quickjs"),
		recursive: true,
	});
}
