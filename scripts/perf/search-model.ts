// biome-ignore-all lint/performance/noAwaitInLoops: one model at a time, or they slow each other down
/**
 * How much memory the search model takes and how many passages it reads in a
 * second, for different settings of its runtime. Runs the app's own worker
 * (apps/web/src/lib/embed-worker.ts) in Chromium. Linux only: the memory comes
 * from /proc. "Same result" is how close the vectors are to those of the first
 * settings in the table that ran, the model at full precision: 1 is the same.
 * Usage: bun scripts/perf/search-model.ts [preset] [settings, such as 1,4]
 */
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { argv, build, serve, sleep } from "bun";
import type { WorkerRequest } from "../../apps/web/src/lib/embed-worker";
import { presetById } from "../../apps/web/src/lib/search-models";

const preset = presetById(argv[2] ?? "default");
if (!preset) {
	throw new Error(`No search model is called ${argv[2]}`);
}
const PASSAGES = 48;
const MB = 1024 * 1024;

type LoadRequest = Extract<WorkerRequest, { type: "load" }>;

interface Variant {
	batch: number;
	/** Another build than the one the app uses. */
	build?: Pick<LoadRequest, "dtype" | "fileName">;
	name: string;
	session?: LoadRequest["session"];
	/** Serves the page so that the runtime may use more than one thread. */
	threads?: boolean;
}

const appBatch = preset.batch ?? 1;
/** Without `session` the worker runs the model as it does in the app. */
const VARIANTS: readonly Variant[] = [
	{ batch: 1, build: { dtype: "fp32" }, name: "Full precision" },
	{
		batch: 1,
		build: { dtype: "q4", fileName: "model_no_gather" },
		name: "The build before (default model only)",
	},
	{ batch: appBatch, name: `As in the app, ${appBatch} at a time` },
	{ batch: 1, name: "One passage at a time" },
	{ batch: 8, name: "Eight at a time" },
	{ batch: appBatch, name: "As in the app, threads", threads: true },
	{ batch: 1, build: { dtype: "q8" }, name: "8-bit build" },
];

const WORDS =
	"ground page note plan week budget garden travel recipe meeting idea letter river window music school paint summer winter answer question market train coffee paper".split(
		" "
	);

/** Passages up to about the longest the app makes, all different. */
const passages = Array.from({ length: PASSAGES }, (_passage, index) =>
	preset.doc(
		`Note ${index + 1}`,
		Array.from(
			{ length: 60 + ((index * 37) % 91) },
			(_word, place) => WORDS[(index * 7 + place * (index + 3)) % WORDS.length]
		).join(" ")
	)
);

const built = await build({
	entrypoints: ["apps/web/src/lib/embed-worker.ts"],
	minify: true,
	target: "browser",
});
const script = await built.outputs[0]?.text();
if (!script) {
	throw new Error("The worker was not built");
}

const pages = serve({
	fetch: ({ url }) => {
		const { pathname } = new URL(url);
		const headers = new Headers({
			"Content-Type": pathname.endsWith(".js")
				? "text/javascript"
				: "text/html",
		});
		if (pathname.startsWith("/threads/")) {
			headers.set("Cross-Origin-Embedder-Policy", "credentialless");
			headers.set("Cross-Origin-Opener-Policy", "same-origin");
		}
		return new Response(
			pathname.endsWith(".js") ? script : "<title>Search model</title>",
			{ headers }
		);
	},
	port: 0,
});

/** Own memory of the browser's page processes, in MB. */
const memory = () => {
	let sum = 0;
	for (const id of readdirSync("/proc")) {
		try {
			if (
				readFileSync(`/proc/${id}/cmdline`, "utf8").includes("--type=renderer")
			) {
				const sizes = readFileSync(`/proc/${id}/smaps_rollup`, "utf8");
				for (const [, size] of sizes.matchAll(/^Private_\w+:\s+(\d+) kB$/gm)) {
					sum += Number(size) * 1024;
				}
			}
		} catch {
			// Not a process, or it has ended.
		}
	}
	return Math.round(sum / MB);
};

const measure = async ({ batch, build: other, session, threads }: Variant) => {
	// The same profile each time, so the model is downloaded once.
	const browser = await chromium.launchPersistentContext(
		join(tmpdir(), "ground-search-model"),
		{ channel: "chromium" }
	);
	let peak = 0;
	const watch = setInterval(() => {
		peak = Math.max(peak, memory());
	}, 250);
	try {
		const page = await browser.newPage();
		await page.goto(`${pages.url}${threads ? "threads/" : ""}`);
		const { model, pooling } = preset;
		const { dtype, fileName } = other ?? preset;
		await page.evaluate(
			(request) => {
				const worker = new Worker("worker.js", { type: "module" });
				const ask = (body: object) =>
					new Promise<unknown>((resolve, reject) => {
						worker.onmessage = ({ data }) => {
							if (data.type === "error") {
								reject(new Error(data.message));
							} else if (data.type === "done") {
								resolve(data.vectors);
							}
						};
						worker.postMessage({ id: 1, ...body });
					});
				Object.assign(window, { ask });
				return ask(request);
			},
			{ dtype, fileName, model, pooling, session, type: "load" }
		);
		const loadPeak = peak;
		const loaded = memory();
		const from = performance.now();
		const found = await page.evaluate(
			async ({ size, texts }) => {
				const { ask } = window as unknown as {
					ask: (body: object) => Promise<Float32Array[]>;
				};
				const vectors: Float32Array[] = [];
				for (let start = 0; start < texts.length; start += size) {
					vectors.push(
						...(await ask({
							texts: texts.slice(start, start + size),
							type: "embed",
						}))
					);
				}
				return vectors.map((vector) => [...vector]);
			},
			{ size: batch, texts: passages }
		);
		const seconds = (performance.now() - from) / 1000;
		await sleep(2000);
		return {
			after: memory(),
			found,
			loaded,
			loadPeak,
			peak,
			speed: PASSAGES / seconds,
		};
	} finally {
		clearInterval(watch);
		await browser.close();
	}
};

const say = (line: string) => process.stdout.write(`${line}\n`);

say(`${preset.detail}, ${PASSAGES} passages of 60 to 150 words.`);
say("");
say(
	"| Settings | Most while loading | Loaded | Most | After | Passages a second | Same result |"
);
say("|---|---|---|---|---|---|---|");
let truth: number[][] = [];
const length = (values: number[]) =>
	Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
/** How close two vectors are in direction, over the numbers the app keeps. */
const closeness = (left: number[], right: number[]) => {
	const one = left.slice(0, preset.dims);
	const other = right.slice(0, preset.dims);
	return (
		one.reduce((sum, value, index) => sum + value * (other[index] ?? 0), 0) /
		(length(one) * length(other))
	);
};
// The first settings are always measured: the others are compared with them.
const picked = new Set(argv[3]?.split(",").map(Number));
const wanted = VARIANTS.filter(
	(_variant, index) => index === 0 || picked.size === 0 || picked.has(index)
);
for (const variant of wanted) {
	try {
		const found = await measure(variant);
		truth = truth.length > 0 ? truth : found.found;
		const same =
			found.found.reduce(
				(sum, vector, index) => sum + closeness(vector, truth[index] ?? []),
				0
			) / PASSAGES;
		say(
			`| ${variant.name} | ${found.loadPeak} MB | ${found.loaded} MB | ${found.peak} MB | ${found.after} MB | ${found.speed.toFixed(2)} | ${same.toFixed(4)} |`
		);
	} catch (error) {
		say(`| ${variant.name} | failed: ${String(error).split("\n")[0]} |`);
	}
}
await pages.stop(true);
process.exit(0);
