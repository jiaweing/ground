// biome-ignore-all lint/performance/noAwaitInLoops: two starts at once slow each other down
/**
 * How long the installed Windows app takes from its start to a page that can
 * be edited, and how much memory it holds when idle, with a 1,000-page folder.
 * Every time counts from the moment the program is started.
 * Usage: bun scripts/perf/desktop.ts <ground-desktop.exe> [runs]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, env, sleep, spawn, spawnSync } from "bun";
import { type GroundTimes, probe } from "./probe";

const [exe = "", runsArg = "7"] = argv.slice(2);
const RUNS = Number(runsArg);
const PAGES = 1000;
const IDLE_MS = 30_000;
/** The first start on a fresh machine can take minutes. */
const LIMIT_MS = 180_000;
/** The search model is downloaded and reads every page once, on the first start. */
const INDEX_MS = 600_000;
/** Longer than the app keeps a search model that nothing uses (semantic.ts). */
const MODEL_REST_MS = 75_000;
const PORT = 9333;
const PARTS = ["window", "frame", "text", "editor"] as const;
const BUDGET = { editor: 1000, memory: 200 };

/** A folder of notes that the app opens by itself, as it does for somebody who used it before. */
const seed = () => {
	const notes = join(env.TEMP ?? ".", "ground-speed", "Notes");
	for (let page = 0; page < PAGES; page += 1) {
		const folder = join(notes, `Folder ${Math.floor(page / 50) + 1}`);
		mkdirSync(folder, { recursive: true });
		writeFileSync(
			join(folder, `Note ${page + 1}.md`),
			`---\ntags: [note]\n---\n\n## Note ${page + 1}\n\n${"A line of text in the note.\n\n".repeat(20)}`
		);
	}
	writeFileSync(join(notes, "Home.md"), "## Home\n\nThe page that is open.\n");
	const config = join(env.APPDATA ?? ".", "ai.amajor.ground");
	mkdirSync(config, { recursive: true });
	writeFileSync(
		join(config, "folders.json"),
		JSON.stringify({
			current: "Notes",
			folders: [{ id: "Notes", path: notes, removed: false }],
		})
	);
};

const within = async <T>(what: string, look: () => Promise<T | undefined>) => {
	const end = Date.now() + LIMIT_MS;
	while (Date.now() < end) {
		const found = await look().catch(() => undefined);
		if (found !== undefined) {
			return found;
		}
		await sleep(10);
	}
	explain();
	throw new Error(`${what} did not come within ${LIMIT_MS / 1000} s`);
};

/** What the app was doing when it did not show its page. */
const explain = () => {
	const { stdout } = spawnSync([
		"pwsh",
		"-NoProfile",
		"-Command",
		`Get-CimInstance Win32_Process -Filter "Name='ground-desktop.exe' or Name='msedgewebview2.exe'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }
		Get-Content "$env:LOCALAPPDATA\\ai.amajor.ground\\logs\\ground.log" -Tail 40`,
	]);
	process.stderr.write(stdout.toString());
};

/** The app's own page, through the WebView's debugging port. */
const connect = async () => {
	const url = await within("The window's page", async () => {
		const answer = await fetch(`http://127.0.0.1:${PORT}/json/list`);
		const targets: { type: string; webSocketDebuggerUrl: string }[] =
			await answer.json();
		return targets.find(({ type }) => type === "page")?.webSocketDebuggerUrl;
	});
	const socket = new WebSocket(url);
	await new Promise((resolve, reject) => {
		socket.onopen = resolve;
		socket.onerror = reject;
	});
	const waiting = new Map<number, (result: unknown) => void>();
	socket.onmessage = ({ data }) => {
		const { id, result } = JSON.parse(String(data));
		waiting.get(id)?.(result);
		waiting.delete(id);
	};
	let count = 0;
	const send = (method: string, params: object = {}) =>
		new Promise<unknown>((resolve) => {
			count += 1;
			waiting.set(count, resolve);
			socket.send(JSON.stringify({ id: count, method, params }));
		});
	const evaluate = async <T>(expression: string) => {
		const { result } = (await send("Runtime.evaluate", {
			expression,
			returnByValue: true,
		})) as { result: { value?: T } };
		return result.value;
	};
	return { close: () => socket.close(), evaluate, send };
};

type Started = Record<(typeof PARTS)[number], number>;

/** Put in twice when the page is already there: the second one must not start over. */
const probeOnce = `if (!window.groundTimes) (${probe})()`;

const start = async () => {
	const from = Date.now();
	const app = spawn([exe], {
		env: {
			...env,
			WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
		},
	});
	const page = await connect();
	await page.send("Page.enable");
	await page.send("Page.addScriptToEvaluateOnNewDocument", {
		source: probeOnce,
	});
	await page.evaluate(probeOnce);
	const { origin, times } = await within("A page to edit", async () => {
		const found = await page.evaluate<{ origin: number; times?: GroundTimes }>(
			"({ origin: performance.timeOrigin, times: window.groundTimes })"
		);
		return (found?.times?.editor ?? 0) > 0 ? found : undefined;
	});
	const after = (time = 0) => Math.round(origin + time - from);
	const started: Started = {
		editor: after(times?.editor),
		frame: after(times?.frame),
		text: after(times?.text),
		window: after(),
	};
	return { app, page, started };
};

const stop = async ({ app, page }: Awaited<ReturnType<typeof start>>) => {
	page.close();
	// Without /F it closes the window as a person does, so the app keeps its settings.
	spawnSync(["taskkill", "/PID", String(app.pid)]);
	await Promise.race([app.exited, sleep(5000)]);
	spawnSync(["taskkill", "/F", "/T", "/PID", String(app.pid)]);
	await sleep(2000);
};

interface Process {
	id: number;
	/** What the WebView uses it for: `renderer` is the page itself. */
	job: string;
	name: string;
	parent: number;
	/** Its own memory, as Task Manager shows it, in bytes. */
	private: number;
	/** With the parts it shares with other programs. */
	resident: number;
}

/** The app's process and everything it started, the WebView's processes included. */
const processes = (root: number) => {
	const { stdout } = spawnSync([
		"pwsh",
		"-NoProfile",
		"-Command",
		`$own = @{}
		Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $own[[int]$_.IDProcess] = [long]$_.WorkingSetPrivate }
		ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | ForEach-Object {
			$job = $_.CommandLine -match '--type=([\\w-]+)' ? $Matches[1] : ''
			@{ id = [int]$_.ProcessId; job = $job; name = $_.Name; parent = [int]$_.ParentProcessId; private = $own[[int]$_.ProcessId] ?? 0; resident = [long]$_.WorkingSetSize }
		})`,
	]);
	const all: Process[] = JSON.parse(stdout.toString());
	const family = new Set([root]);
	for (let size = 0; size !== family.size; ) {
		({ size } = family);
		for (const { id, parent } of all) {
			if (family.has(parent)) {
				family.add(id);
			}
		}
	}
	return all.filter(({ id }) => family.has(id));
};

const say = (line: string) => process.stdout.write(`${line}\n`);
const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);
const own = (list: Process[]) =>
	mb(list.reduce((sum, one) => sum + one.private, 0));
const withShared = (list: Process[]) =>
	mb(list.reduce((sum, one) => sum + one.resident, 0));
/** A file the program only looks into, like the model of llama-server, counts as shared. */
const table = (list: Process[]) => {
	say("");
	say("| Process | Own memory | With shared parts |");
	say("|---|---|---|");
	for (const { job, name, private: bytes, resident } of list) {
		say(`| ${name} ${job} | ${mb(bytes)} MB | ${mb(resident)} MB |`);
	}
	say(`| **Together** | ${own(list)} MB | ${withShared(list)} MB |`);
	say("");
};
const median = (values: number[]) =>
	[...values].sort((left, right) => left - right)[
		Math.floor(values.length / 2)
	] ?? 0;

seed();
say("| Start | Window's page | Sidebar | Text | Page to edit |");
say("|---|---|---|---|---|");
const row = (name: string, started: Started) =>
	say(
		`| ${name} | ${PARTS.map((part) => `${started[part]} ms`).join(" | ")} |`
	);

const first = await start();
row("First after the install", first.started);
// The folder is read and put in the search index once; later starts find it done.
const indexFrom = Date.now();
let atPeak: Process[] = [];
let sharedPeak = 0;
/** When llama.cpp ran the model outside the window (embed-native.ts) for the first and the last time. */
let outsideFrom = 0;
let outsideTo = 0;
let indexed = false;
while (!indexed && Date.now() - indexFrom < INDEX_MS) {
	await sleep(5000);
	const now = processes(first.app.pid);
	if (own(now) > own(atPeak)) {
		atPeak = now;
	}
	sharedPeak = Math.max(sharedPeak, withShared(now));
	if (now.some(({ name }) => name.startsWith("llama-server"))) {
		outsideTo = Math.round((Date.now() - indexFrom) / 1000);
		outsideFrom ||= outsideTo;
	}
	indexed = Boolean(
		await first.page.evaluate("localStorage.getItem('ground:search-model')")
	);
}
const indexSeconds = Math.round((Date.now() - indexFrom) / 1000);
await sleep(MODEL_REST_MS);
const afterIndex = own(processes(first.app.pid));
// Opens the page that the next starts find open.
await first.page.evaluate(
	`document.querySelector('[data-tree-path="Home.md"] [data-row-main]')?.click()`
);
await sleep(3000);
await stop(first);

const runs: Started[] = [];
for (let run = 1; run <= RUNS; run += 1) {
	const open = await start();
	runs.push(open.started);
	row(String(run), open.started);
	await stop(open);
}
const middle = Object.fromEntries(
	PARTS.map((part) => [part, median(runs.map((run) => run[part]))])
) as Started;
row("**Median, without the first**", middle);

const idle = await start();
const grows: string[] = [];
for (let part = 1; part <= 3; part += 1) {
	await sleep(IDLE_MS / 3);
	const sizes = processes(idle.app.pid)
		.filter(({ private: bytes }) => bytes > 50 * 1024 * 1024)
		.map(({ job, private: bytes }) => `${job || "app"} ${mb(bytes)} MB`);
	grows.push(`${(part * IDLE_MS) / 3000} s: ${sizes.join(", ")}`);
}
const heap = (await idle.page.send("Runtime.getHeapUsage")) as {
	totalSize: number;
	usedSize: number;
};
const title = await idle.page.evaluate<number>(
	"(document.querySelector('[aria-label=\"Page content\"]')?.textContent ?? '').length"
);
const family = processes(idle.app.pid);
await stop(idle);
say("");
say(
	`Memory after ${IDLE_MS / 1000} s idle, ${PAGES} pages in the folder, ${title} characters on the open page:`
);
table(family);
const memory = own(family);
say(
	`The page's scripts hold ${mb(heap.usedSize)} MB of ${mb(heap.totalSize)} MB. Over 50 MB after ${grows.join("; ")}.`
);
say("");
say(
	`Search by meaning on the first start: ${indexed ? "every page read" : "not done"} after ${indexSeconds} s, downloads included, at most ${own(atPeak)} MB meanwhile (${sharedPeak} MB with shared parts), ${afterIndex} MB ${MODEL_REST_MS / 1000} s later. ${outsideTo > 0 ? `llama.cpp ran the model outside the window from ${outsideFrom} s to ${outsideTo} s` : "The window ran the model"}. At its most:`
);
table(atPeak);
say(
	`Start: ${middle.editor} ms, the budget is ${BUDGET.editor} ms. Own memory: ${memory} MB, the budget is ${BUDGET.memory} MB.`
);
// The WebView's processes can outlive the app for a moment and keep the script open.
process.exit(0);
