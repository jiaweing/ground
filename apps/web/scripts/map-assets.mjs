/**
 * Copies what the map view loads on its own (its worker and its styles) to
 * public/map. A worker needs a file at an address of its own, and `.js` is
 * served as a script everywhere.
 */
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = dirname(
	createRequire(import.meta.url).resolve(
		"maplibre-gl/dist/maplibre-gl-worker.mjs"
	)
);
const target = fileURLToPath(new URL("../public/map/", import.meta.url));

rmSync(target, { force: true, recursive: true });
mkdirSync(target, { recursive: true });
copyFileSync(
	join(dist, "maplibre-gl-worker.mjs"),
	join(target, "maplibre-gl-worker.js")
);
copyFileSync(join(dist, "maplibre-gl.css"), join(target, "maplibre-gl.css"));
