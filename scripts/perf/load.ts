// biome-ignore-all lint/performance/noAwaitInLoops: two things timed at once slow each other down
/**
 * How long the app takes to start and to open a page, in Chromium, on the
 * static export. Medians of several runs.
 * Usage: bun scripts/perf/load.ts [apps/web/out] [runs]
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { type BrowserContext, chromium, type Page } from "@playwright/test";
import { argv, file, gzipSync, serve } from "bun";
import { type GroundTimes, type ProbedWindow, probe } from "./probe";

const [root = "apps/web/out", runsArg = "7"] = argv.slice(2);
const RUNS = Number(runsArg);
const PARTS = ["paint", "frame", "pages", "text", "editor"] as const;
const PACKED = new Set([".css", ".html", ".js", ".json", ".txt"]);

/** A web host as the live one is: compressed, and hashed files kept by the browser. */
const packed = new Map<string, Uint8Array<ArrayBuffer>>();
const server = serve({
	async fetch(request) {
		const { pathname } = new URL(request.url);
		const path = normalize(
			join(root, pathname === "/" ? "index.html" : pathname)
		);
		const found = file(path);
		if (!(await found.exists())) {
			return new Response("Not found", { status: 404 });
		}
		const headers: Record<string, string> = {
			"cache-control": pathname.startsWith("/_next/static/")
				? "public, max-age=31536000, immutable"
				: "no-cache",
			"content-type": found.type,
		};
		if (!PACKED.has(extname(path))) {
			return new Response(found, { headers });
		}
		const body = packed.get(path) ?? gzipSync(await found.bytes());
		packed.set(path, body);
		return new Response(body, {
			headers: { ...headers, "content-encoding": "gzip" },
		});
	},
	hostname: "127.0.0.1",
	port: 0,
});
const base = server.url.href;

const median = (values: number[]): number => {
	const sorted = [...values].sort((left, right) => left - right);
	return Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0);
};

interface Speed {
	/** How many times slower than this computer. */
	cpu: number;
	/** A phone's network, or the local one. */
	slowNetwork: boolean;
}

const slowDown = async (page: Page, { cpu, slowNetwork }: Speed) => {
	const session = await page.context().newCDPSession(page);
	await session.send("Emulation.setCPUThrottlingRate", { rate: cpu });
	if (slowNetwork) {
		await session.send("Network.enable");
		// Chrome's "Fast 4G".
		await session.send("Network.emulateNetworkConditions", {
			downloadThroughput: (9000 * 1000 * 0.9) / 8,
			latency: 60 * 2.75,
			offline: false,
			uploadThroughput: (1500 * 1000 * 0.9) / 8,
		});
	}
};

type Started = GroundTimes & { busy: number; kb: number; paint: number };

const start = async (context: BrowserContext, speed: Speed) => {
	const page = await context.newPage();
	await page.addInitScript(probe);
	await slowDown(page, speed);
	await page.goto(base);
	await page.waitForFunction(
		() => ((window as ProbedWindow).groundTimes?.editor ?? 0) > 0,
		null,
		{ polling: 50, timeout: 120_000 }
	);
	const started: Started = await page.evaluate(async () => {
		const tasks = await new Promise<PerformanceEntry[]>((resolve) => {
			const observer = new PerformanceObserver((list) => {
				observer.disconnect();
				resolve(list.getEntries());
			});
			observer.observe({ buffered: true, type: "longtask" });
			setTimeout(() => resolve([]), 500);
		});
		const times = (window as ProbedWindow).groundTimes ?? {};
		const scripts = performance
			.getEntriesByType("resource")
			.filter((entry) => entry.name.endsWith(".js"))
			.filter((entry) => entry.startTime < (times.editor ?? 0));
		return {
			...times,
			busy: tasks
				.filter((task) => task.startTime < (times.editor ?? 0))
				.reduce((sum, task) => sum + task.duration, 0),
			kb:
				scripts.reduce(
					(sum, entry) =>
						sum + (entry as PerformanceResourceTiming).encodedBodySize,
					0
				) / 1024,
			paint:
				performance.getEntriesByName("first-contentful-paint")[0]?.startTime ??
				0,
		};
	});
	return { page, started };
};

const report = (name: string, runs: Started[]) => {
	const line = [...PARTS, "busy", "kb"]
		.map(
			(part) =>
				`${part} ${median(runs.map((run) => run[part as keyof Started] ?? 0))}`
		)
		.join("  ");
	process.stdout.write(`LOAD ${name.padEnd(34)} ${line}\n`);
};

const BLOCKS = 2000;
const longPage = Array.from({ length: BLOCKS }, (_, index) =>
	index % 10 === 0
		? `## Part ${index / 10 + 1}`
		: `Line ${index} of the **long** page, with a [link](https://example.com) in it.`
).join("\n\n");
const PAGES: Record<string, string> = {
	"Long.md": longPage,
	"Second.md": "## Second\n\n- One\n- Two\n\nThe second page ends here.\n",
	"Third.md": "## Third\n\n- [ ] To do\n\nThe third page ends here.\n",
};

const seed = (page: Page) =>
	page.evaluate(async (pages) => {
		const origin = await navigator.storage.getDirectory();
		const dir = await origin.getDirectoryHandle("Ground", { create: true });
		for (const [name, text] of Object.entries(pages)) {
			const handle = await dir.getFileHandle(name, { create: true });
			const writable = await handle.createWritable();
			await writable.write(text);
			await writable.close();
		}
	}, PAGES);

/** From the click on a page in the sidebar to the frame that shows its text. */
const openTime = (page: Page, path: string, text: string) =>
	page.evaluate(
		([row, wanted]) =>
			new Promise<number>((resolve) => {
				const button = document.querySelector<HTMLElement>(
					`[data-tree-path="${row}"] [data-row-main]`
				);
				const from = performance.now();
				const check = () => {
					const shown = document
						.querySelector('[aria-label="Page content"]')
						?.textContent?.includes(wanted as string);
					if (shown) {
						requestAnimationFrame(() =>
							setTimeout(() => resolve(performance.now() - from))
						);
					} else {
						requestAnimationFrame(check);
					}
				};
				button?.click();
				check();
			}),
		[path, text]
	);

const browser = await chromium.launch();
for (const [name, speed] of [
	["first visit, phone on 4G", { cpu: 4, slowNetwork: true }],
	["first visit, computer", { cpu: 1, slowNetwork: true }],
] as const) {
	const runs: Started[] = [];
	for (let run = 0; run < RUNS; run += 1) {
		const context = await browser.newContext();
		runs.push((await start(context, speed)).started);
		await context.close();
	}
	report(name, runs);
}
await browser.close();

// Coming back: the browser keeps the files and the compiled code.
const profile = mkdtempSync(join(tmpdir(), "ground-perf-"));
const returning = await chromium.launchPersistentContext(profile);
const first = await start(returning, { cpu: 1, slowNetwork: false });
await seed(first.page);
await first.page.close();
for (const [name, speed] of [
	["next visit, computer", { cpu: 1, slowNetwork: false }],
	["next visit, 4x slower", { cpu: 4, slowNetwork: false }],
] as const) {
	const runs: Started[] = [];
	for (let run = 0; run < RUNS + 2; run += 1) {
		const { page, started } = await start(returning, speed);
		await page.waitForTimeout(500);
		await page.close();
		if (run > 1) {
			runs.push(started);
		}
	}
	report(name, runs);
}

const { page: open } = await start(returning, { cpu: 1, slowNetwork: false });
await open.waitForTimeout(1500);
const opens = {
	long: [] as number[],
	short: [] as number[],
	whole: [] as number[],
};
for (let run = 0; run < RUNS; run += 1) {
	opens.short.push(await openTime(open, "Second.md", "second page ends"));
	opens.short.push(await openTime(open, "Third.md", "third page ends"));
	const from = Date.now();
	opens.long.push(await openTime(open, "Long.md", "Line 1 "));
	await open
		.getByText(`Line ${BLOCKS - 1} `)
		.waitFor({ state: "attached", timeout: 60_000 });
	opens.whole.push(Date.now() - from);
	await open.waitForTimeout(300);
}
for (const [name, times] of Object.entries(opens)) {
	process.stdout.write(
		`OPEN ${name.padEnd(34)} median ${median(times)}  slowest ${Math.round(Math.max(...times))}\n`
	);
}

// Typing in the long page: from each key to the frame that shows it.
await open.getByText("Line 5 of the").click();
await open.evaluate(() => {
	const frames: number[] = [];
	(window as unknown as { keys: number[] }).keys = frames;
	window.addEventListener(
		"keydown",
		() => {
			const from = performance.now();
			requestAnimationFrame(() =>
				setTimeout(() => frames.push(performance.now() - from))
			);
		},
		true
	);
});
await open.keyboard.type("The quick brown fox jumps over the lazy dog", {
	delay: 60,
});
await open.waitForTimeout(300);
const keys = (
	await open.evaluate(() => (window as unknown as { keys: number[] }).keys)
).sort((a, b) => a - b);
process.stdout.write(
	`TYPE ${"long".padEnd(34)} median ${median(keys)}  p95 ${Math.round(keys[Math.floor(keys.length * 0.95)] ?? 0)}\n`
);
await returning.close();
rmSync(profile, { force: true, recursive: true });
await server.stop(true);
process.exit(0);
