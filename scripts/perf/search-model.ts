// biome-ignore-all lint/performance/noAwaitInLoops: one model at a time, or they slow each other down
/**
 * How much memory the search model takes and how many passages it reads in a
 * second, for different settings of its runtime. Runs the app's own worker
 * (apps/web/src/lib/embed-worker.ts) in Chromium. Linux only: the memory comes
 * from /proc.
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

type Session = Extract<WorkerRequest, { type: "load" }>["session"];

interface Variant {
	batch: number;
	name: string;
	session?: Session;
	/** Serves the page so that the runtime may use more than one thread. */
	threads?: boolean;
}

const plain = {};
const lean = { enableCpuMemArena: false, enableMemPattern: false };
const unpacked = { extra: { session: { disable_prepacking: "1" } } };
const VARIANTS: readonly Variant[] = [
	{ batch: 8, name: "As it was", session: plain },
	{ batch: 1, name: "One passage at a time", session: plain },
	{ batch: 8, name: "No arena", session: lean },
	{ batch: 1, name: "No arena, one at a time", session: lean },
	{
		batch: 1,
		name: "No arena, one at a time, not packed",
		session: { ...lean, ...unpacked },
	},
	{ batch: 8, name: "Threads", session: plain, threads: true },
	{
		batch: 1,
		name: "Threads, no arena, one at a time",
		session: lean,
		threads: true,
	},
];

const WORDS =
	"ground page note plan week budget garden travel recipe meeting idea letter river window music school paint summer winter answer question market train coffee paper".split(
		" "
	);

/** Passages of about the longest length the app makes, all different. */
const passages = Array.from({ length: PASSAGES }, (_passage, index) =>
	preset.doc(
		`Note ${index + 1}`,
		Array.from(
			{ length: 150 },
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

const measure = async ({ batch, session, threads }: Variant) => {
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
		const { dtype, fileName, model, pooling } = preset;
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
		const first = await page.evaluate(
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
				return [...(vectors[0] ?? [])];
			},
			{ size: batch, texts: passages }
		);
		const seconds = (performance.now() - from) / 1000;
		await sleep(2000);
		return {
			after: memory(),
			first,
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

say(`${preset.detail}, ${PASSAGES} passages of about 1,000 characters.`);
say("");
say(
	"| Settings | Most while loading | Loaded | Most | After | Passages a second | Same result |"
);
say("|---|---|---|---|---|---|---|");
let truth: number[] = [];
// The first settings are always measured: the others are compared with them.
const picked = new Set(argv[3]?.split(",").map(Number));
const wanted = VARIANTS.filter(
	(_variant, index) => index === 0 || picked.size === 0 || picked.has(index)
);
for (const variant of wanted) {
	try {
		const found = await measure(variant);
		truth = truth.length > 0 ? truth : found.first;
		const length = (values: number[]) =>
			Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
		const same =
			found.first.reduce(
				(sum, value, index) => sum + value * (truth[index] ?? 0),
				0
			) /
			(length(found.first) * length(truth));
		say(
			`| ${variant.name} | ${found.loadPeak} MB | ${found.loaded} MB | ${found.peak} MB | ${found.after} MB | ${found.speed.toFixed(2)} | ${same.toFixed(4)} |`
		);
	} catch (error) {
		say(`| ${variant.name} | failed: ${String(error).split("\n")[0]} |`);
	}
}
await pages.stop(true);
process.exit(0);
