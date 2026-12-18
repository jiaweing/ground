/**
 * App shots for the landing page (apps/landing): the real web app with a
 * workspace about Ground itself (its release notes, install notes and its
 * public GitHub issues as a database), written into the browser workspace the
 * way an opened folder holds it. Each shot is printed as WebP between marker
 * lines so `pull.sh` can decode it from the job log, at full size and at half
 * width (`-sm`).
 * Usage: bun scripts/shots/landing.ts [--base https://ground-app.j14.workers.dev] [--shots name,name]
 */
import { type Browser, chromium, type Page } from "@playwright/test";
import { argv } from "bun";

const LINE = 76;
const QUALITY = 0.86;
const REPO = "jiaweing/ground";

function readArg(name: string, fallback: string): string {
	const index = argv.indexOf(name);
	return index >= 0 ? (argv[index + 1] ?? fallback) : fallback;
}

const base = readArg("--base", "https://ground-app.j14.workers.dev");
const wanted = readArg("--shots", "all");

const RELEASE_NOTES = `---
cover: green
---
Every release of Ground, newest first. The desktop app updates itself.

## 0.2.9

- Seasonal effects in the title bar of the desktop app, on their dates
- Settings > General > Seasonal effects turns them off
- The page fades into the background under the title bar

## 0.2.8

- Ground starts faster
- Long pages and big folders open faster

## 0.2.7

- PDFs, Word, Excel, PowerPoint, images, video and sound open in Ground

## 0.2.6

- Several folders as workspaces, with progress while one opens

## 0.2.4

- Database views: table, board and list, with saved filters and sorts
`;

const INSTALL = `---
cover: blue
---
Ground runs on Windows, macOS, Linux and Android, and in the browser.

- Windows: the setup file, or the .msi for managed computers
- macOS: one universal app for Apple silicon and Intel
- Linux: AppImage, .deb or .rpm
- Android: the .apk
- iPhone and iPad: the web app

> [!note] One folder, every device
> A workspace is a folder of Markdown files. Keep it in iCloud Drive, Dropbox, Syncthing or Git to have it on every device.
`;

/** Ground's public issues on GitHub as a database (docs/format.md, Databases). */
const DB_TITLE = "Ground issues";

const options = (names: [string, string][]) =>
	names.map(([name, color]) => ({
		color,
		id: name.toLowerCase().replace(/\W+/g, "-"),
		name,
	}));

const AREAS: [string, string][] = [
	["Database", "brand"],
	["Desktop", "blue"],
	["Editor", "pink"],
	["Installer", "orange"],
	["Docs", "purple"],
	["Sync", "green"],
	["Mobile", "yellow"],
	["Plugins", "red"],
	["Infra", "gray"],
	["CI", "gray"],
];

const DB_SCHEMA = {
	properties: [
		{ id: "title", name: "Item", type: "title" },
		{
			id: "state",
			name: "State",
			options: [
				{ color: "gray", group: "todo", id: "open", name: "Open" },
				{
					color: "blue",
					group: "in-progress",
					id: "in-progress",
					name: "In progress",
				},
				{ color: "green", group: "done", id: "done", name: "Done" },
			],
			type: "status",
		},
		{
			id: "priority",
			name: "Priority",
			options: options([
				["Critical", "red"],
				["High", "orange"],
				["Medium", "yellow"],
				["Low", "gray"],
			]),
			type: "select",
		},
		{
			id: "type",
			name: "Type",
			options: options([
				["Bug", "red"],
				["Feature", "blue"],
				["Enhancement", "brand"],
				["Chore", "gray"],
				["Docs", "purple"],
				["Test", "green"],
				["Security", "orange"],
			]),
			type: "select",
		},
		{ id: "area", name: "Area", options: options(AREAS), type: "multi-select" },
		{ id: "opened", name: "Opened", type: "date" },
		{ id: "number", name: "Number", type: "number" },
		{ id: "issue", name: "Issue", type: "url" },
	],
	views: [
		{ groupBy: "state", id: "board", name: "Board", type: "board" },
		{
			id: "all",
			name: "All",
			sorts: [{ direction: "desc", property: "number" }],
			type: "table",
		},
		{ id: "list", name: "List", type: "list" },
	],
};

interface GitHubIssue {
	created_at: string;
	labels: { name: string }[];
	number: number;
	pull_request?: unknown;
	state: "open" | "closed";
	state_reason?: string | null;
	title: string;
}

const capital = (word: string): string =>
	word.length <= 2
		? word.toUpperCase()
		: `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** The values of the labels that start with `prefix:`. */
const labelled = (issue: GitHubIssue, prefix: string): string[] =>
	issue.labels
		.map((label) => label.name)
		.filter((name) => name.startsWith(`${prefix}:`))
		.map((name) => capital(name.slice(prefix.length + 1)));

/** A title as a file name (docs/format.md, Titles and file names). */
const fileStem = (title: string): string =>
	title
		.replace(/[\\/:*?"<>|#^[\]]/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^[\s.]+|[\s.]+$/g, "");

function issueNote(issue: GitHubIssue): [string, string] {
	const stem = fileStem(issue.title);
	let state = "Open";
	if (issue.state === "closed") {
		state = "Done";
	} else if (
		issue.labels.some((label) => label.name === "status:in-progress")
	) {
		state = "In progress";
	}
	const values: Record<string, unknown> = {
		Area: labelled(issue, "area"),
		Issue: `https://github.com/${REPO}/issues/${issue.number}`,
		Number: issue.number,
		Opened: issue.created_at.slice(0, 10),
		Priority: labelled(issue, "priority")[0] ?? null,
		State: state,
		Type: labelled(issue, "type")[0] ?? null,
		...(stem === issue.title ? {} : { title: issue.title }),
	};
	const yaml = Object.entries(values)
		.filter(([, value]) => value !== null)
		.map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
		.join("\n");
	return [`${DB_TITLE}/${stem}.md`, `---\n${yaml}\n---\n`];
}

/** The latest public issues, not the pull requests and not the ones closed as not planned. */
async function issueFiles(): Promise<[string, string][]> {
	const response = await fetch(
		`https://api.github.com/repos/${REPO}/issues?state=all&per_page=60`,
		{ headers: { accept: "application/vnd.github+json" } }
	);
	if (!response.ok) {
		throw new Error(`GitHub issues: ${response.status}`);
	}
	const issues = ((await response.json()) as GitHubIssue[]).filter(
		(issue) => !issue.pull_request && issue.state_reason !== "not_planned"
	);
	return [
		[
			`${DB_TITLE}.md`,
			`---\nid: groundissues\ndatabase: ${JSON.stringify(DB_SCHEMA)}\n---\nThe public issues of Ground on GitHub.\n`,
		],
		...issues.slice(0, 24).map(issueNote),
	];
}

const FILES: [string, string][] = [
	["Release notes.md", RELEASE_NOTES],
	["Install Ground.md", INSTALL],
	...(await issueFiles()),
];

const pageUrl = (file: string, view?: string): string =>
	`/?page=${encodeURIComponent(file)}${view ? `&view=${view}` : ""}`;

/** Write the workspace into the browser's private file system, under `Ground/`. */
async function writeWorkspace(page: Page): Promise<void> {
	// A new workspace opens on its Getting started page.
	await page.getByLabel("Page content").getByText("Try it").waitFor();
	await page.evaluate(async (files) => {
		const origin = await navigator.storage.getDirectory();
		const root = await origin.getDirectoryHandle("Ground", { create: true });
		for (const [path, text] of files) {
			const parts = path.split("/");
			const name = parts.pop() as string;
			let dir = root;
			for (const part of parts) {
				// biome-ignore lint/performance/noAwaitInLoops: each folder holds the next
				dir = await dir.getDirectoryHandle(part, { create: true });
			}
			const file = await dir.getFileHandle(name, { create: true });
			const writable = await file.createWritable();
			await writable.write(text);
			await writable.close();
		}
	}, FILES);
}

async function open(page: Page, file: string, view?: string): Promise<void> {
	await page.goto(new URL(pageUrl(file, view), base).href);
}

const content = (page: Page) => page.getByLabel("Page content");
const article = (page: Page) => page.locator("main article");

async function openNotes(page: Page): Promise<void> {
	await open(page, "Release notes.md");
	await content(page).getByText("Seasonal effects in the title bar").waitFor();
}

async function palette(page: Page, query: string): Promise<void> {
	await page.keyboard.press("Control+k");
	await page.getByPlaceholder("Search pages or type a command").fill(query);
}

interface Shot {
	act: (page: Page) => Promise<void>;
	name: string;
	only?: "desktop" | "phone";
}

const SHOTS: Shot[] = [
	{ act: openNotes, name: "notes" },
	{
		act: async (page) => {
			await open(page, `${DB_TITLE}.md`, "board");
			await article(page)
				.getByText("In progress", { exact: true })
				.first()
				.waitFor();
		},
		name: "board",
	},
	{
		act: async (page) => {
			await open(page, `${DB_TITLE}.md`, "all");
			await article(page)
				.getByText("Landing page for Ground", { exact: true })
				.waitFor();
		},
		name: "table",
		only: "desktop",
	},
	{
		act: async (page) => {
			await open(page, "Install Ground.md");
			await content(page).getByText("One folder, every device").waitFor();
		},
		name: "install",
	},
	{
		act: async (page) => {
			await openNotes(page);
			await palette(page, "install");
			await page
				.getByRole("option", { name: "Install Ground" })
				.first()
				.waitFor();
		},
		name: "search",
		only: "desktop",
	},
	{
		act: async (page) => {
			await openNotes(page);
			await page.keyboard.press("Control+j");
			const question = page.getByRole("textbox", { name: "Question" });
			await question.waitFor();
			await question.fill("What changed in 0.2.9?");
		},
		name: "ask",
		only: "desktop",
	},
	{
		act: async (page) => {
			await openNotes(page);
			await page
				.locator("aside")
				.getByRole("button", { exact: true, name: "Ground" })
				.click();
			await page.getByRole("menuitem", { name: "Settings" }).click();
			await page
				.getByRole("navigation", { name: "Settings sections" })
				.getByRole("button", { exact: true, name: "AI" })
				.click();
			await page.waitForTimeout(400);
		},
		name: "settings-ai",
		only: "desktop",
	},
	{
		act: async (page) => {
			await openNotes(page);
			await palette(page, "Import from Notion");
			await page
				.getByRole("option", { exact: true, name: "Import from Notion" })
				.click();
			await page.getByText("Notion export zip").first().waitFor();
		},
		name: "notion",
	},
];

interface Variant {
	dpr: number;
	height: number;
	name: string;
	phone: boolean;
	scheme: "light" | "dark";
	width: number;
}

const VARIANTS: Variant[] = [
	{
		dpr: 2,
		height: 860,
		name: "desktop-light",
		phone: false,
		scheme: "light",
		width: 1360,
	},
	{
		dpr: 2,
		height: 860,
		name: "desktop-dark",
		phone: false,
		scheme: "dark",
		width: 1360,
	},
	{
		dpr: 3,
		height: 844,
		name: "phone-light",
		phone: true,
		scheme: "light",
		width: 390,
	},
	{
		dpr: 3,
		height: 844,
		name: "phone-dark",
		phone: true,
		scheme: "dark",
		width: 390,
	},
];

function emit(name: string, data: string): void {
	const lines: string[] = [`@@SHOT-BEGIN ${name}`];
	for (let i = 0; i < data.length; i += LINE) {
		lines.push(data.slice(i, i + LINE));
	}
	lines.push(`@@SHOT-END ${name}`);
	process.stdout.write(`${lines.join("\n")}\n`);
}

/** PNG to WebP at full size and half width, in a blank page so no site rules apply. */
function toWebp(
	converter: Page,
	png: Buffer
): Promise<{ full: string; small: string }> {
	return converter.evaluate(
		async ({ data, quality }) => {
			const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
			const bitmap = await createImageBitmap(
				new Blob([bytes], { type: "image/png" })
			);
			const encode = (scale: number) => {
				const canvas = document.createElement("canvas");
				canvas.width = Math.round(bitmap.width * scale);
				canvas.height = Math.round(bitmap.height * scale);
				const context = canvas.getContext("2d") as CanvasRenderingContext2D;
				context.imageSmoothingQuality = "high";
				context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
				return canvas.toDataURL("image/webp", quality).split(",")[1] as string;
			};
			return { full: encode(1), small: encode(0.5) };
		},
		{ data: png.toString("base64"), quality: QUALITY }
	);
}

async function shoot(
	browser: Browser,
	converter: Page,
	shot: Shot,
	variant: Variant
): Promise<boolean> {
	const context = await browser.newContext({
		colorScheme: variant.scheme,
		deviceScaleFactor: variant.dpr,
		hasTouch: variant.phone,
		isMobile: variant.phone,
		viewport: { height: variant.height, width: variant.width },
	});
	const page = await context.newPage();
	const name = `${shot.name}-${variant.name}`;
	try {
		await page.goto(base);
		await writeWorkspace(page);
		await shot.act(page);
		if (!variant.phone) {
			await page.mouse.move(variant.width - 4, variant.height - 4);
		}
		await page.waitForTimeout(600);
		const { full, small } = await toWebp(converter, await page.screenshot());
		emit(`${name}.webp`, full);
		emit(`${name}-sm.webp`, small);
		process.stdout.write(`shot ${name}\n`);
		return true;
	} catch (error) {
		process.stdout.write(`shot ${name} FAILED ${String(error)}\n`);
		const png = await page.screenshot().catch(() => null);
		if (png) {
			emit(`${name}-FAILED.png`, png.toString("base64"));
		}
		return false;
	} finally {
		await context.close();
	}
}

const names = wanted.split(",").map((name) => name.trim());
const selected =
	wanted === "all" ? SHOTS : SHOTS.filter((shot) => names.includes(shot.name));
if (selected.length === 0) {
	throw new Error(`No shot matches "${wanted}"`);
}

const browser = await chromium.launch();
const converter = await browser.newPage();
const jobs = selected.flatMap((shot) =>
	VARIANTS.filter(
		(variant) => !shot.only || (shot.only === "phone") === variant.phone
	).map((variant) => () => shoot(browser, converter, shot, variant))
);
// One browser context at a time keeps memory flat on the build VM.
const results = await jobs.reduce<Promise<boolean[]>>(
	(previous, job) => previous.then(async (done) => [...done, await job()]),
	Promise.resolve([])
);
await browser.close();
const failures = results.filter((ok) => !ok).length;
if (failures > 0) {
	process.stdout.write(`${failures} shots failed\n`);
	process.exit(1);
}
