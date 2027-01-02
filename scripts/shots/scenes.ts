import type { Locator, Page } from "@playwright/test";
import { trace } from "../trace";
import {
	dbArea,
	drag,
	expectInFile,
	expectView,
	guideOpen,
	middleOf,
	openDatabaseFiles,
	saved,
	viewTab,
	type WorkspaceFile,
} from "./database";
import { DATABASE_VIEW_SCENES } from "./database-views";
import { DRAWER_SCENES } from "./drawers";
import { FLOW_SCENES } from "./flows";
import { PICKER_SCENES } from "./pickers";
import { PLUGIN_SCENES } from "./plugins";
import { sampleFiles, zip } from "./samples";
import { SLIDE_SCENES } from "./tab-slide";

export interface Variant {
	height: number;
	mobile: boolean;
	name: string;
	scheme: "light" | "dark";
	/** An iPad: the desktop layout under a finger. */
	tablet?: boolean;
	width: number;
}

/** What the seed step created, so scenes can open the right page. */
export interface SeedResult {
	pages: Record<string, string>;
}

export interface Scene {
	act?: (
		page: Page,
		context: {
			seed?: SeedResult;
			/** Takes a picture on the way, named after the scene and this. */
			shot?: (name: string) => Promise<void>;
			variant: Variant;
		}
	) => Promise<void>;
	/** Shoot a fresh browser with no workspace content. */
	fresh?: boolean;
	name: string;
	/** Shoot at one width only, for a screen the other width does not have. */
	only?: "desktop" | "phone";
	path?: (seed?: SeedResult) => string;
	/** Shoot on an iPad as well. */
	tablet?: boolean;
}

/**
 * Nothing to carry between scenes: browser pages live in the origin private
 * file system, which a saved storage state leaves out. Scenes that need pages
 * call `writePages` themselves.
 */
export function seedWorkspace(_page: Page): Promise<SeedResult> {
	return Promise.resolve({ pages: {} });
}

const PARENT = "Minimal pass";
const SAVE_WAIT = 1200;

const TITLE = '[aria-label="Page title"]';

/**
 * Name the new page, then go to its body. The new page opens with its title
 * focused and its starting name selected, so typing replaces the name.
 */
async function nameAndWrite(
	page: Page,
	title: string,
	lines: string[]
): Promise<void> {
	// Wait for the new page itself: the page before it also has a title field.
	await page.locator(`${TITLE}:focus`).waitFor();
	await page.keyboard.type(title);
	await page.keyboard.press("Enter");
	// The breadcrumb takes the new name once the file is renamed.
	await page.locator("header").getByText(title).waitFor();
	await page.waitForTimeout(400);
	await page.getByLabel("Page content").click();
	await lines.reduce<Promise<void>>(
		(previous, line) =>
			previous.then(async () => {
				await page.keyboard.type(line, { delay: 4 });
				await page.keyboard.press("Enter");
			}),
		Promise.resolve()
	);
	await page.waitForTimeout(SAVE_WAIT);
}

/** The New page button of the sidebar, in the drawer on phones. */
async function newTopPage(page: Page, variant: Variant): Promise<void> {
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { exact: true, name: "New page" })
			.click();
		return;
	}
	await page
		.locator("aside")
		.getByRole("button", { exact: true, name: "New page" })
		.click();
}

async function newChildPage(page: Page, variant: Variant): Promise<void> {
	const name = `New page in ${PARENT}`;
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
		await page.getByRole("dialog").getByRole("button", { name }).click();
		return;
	}
	await page.locator("aside").getByText(PARENT).hover();
	await page.locator("aside").getByRole("button", { name }).click();
}

/** Create three pages through the app, the way a user would, and end on the first. */
export async function writePages(page: Page, variant: Variant): Promise<void> {
	await guideOpen(page);
	await newTopPage(page, variant);
	await nameAndWrite(page, PARENT, [
		"## What changed",
		"- One surface: the sidebar shares the page background",
		"- Search and New page are icons, not labelled rows",
		"- Settings, folders, import and export sit in the workspace menu",
		"",
		"## Why",
		"The chrome stays dim until the pointer is on it, so the page is the only thing at full contrast.",
	]);
	await newChildPage(page, variant);
	await nameAndWrite(page, "Sidebar", [
		"Rows are text only. A page with pages inside keeps its chevron.",
	]);
	await newTopPage(page, variant);
	await nameAndWrite(page, "Top bar", [
		"The save dot takes colour only while saving or when a save fails.",
	]);
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { exact: true, name: PARENT })
			.click();
	} else {
		await page
			.locator("aside")
			.getByRole("button", { exact: true, name: PARENT })
			.click();
	}
	await page.getByLabel("Page content").getByText("What changed").waitFor();
	await page.mouse.move(900, 600);
}

/** The sidebar, or the drawer on phones. */
const sidebar = (page: Page, variant: Variant) =>
	variant.mobile ? page.getByRole("dialog") : page.locator("aside");

export async function openWorkspaceMenu(
	page: Page,
	variant: Variant,
	workspace = "Ground"
): Promise<void> {
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
	await sidebar(page, variant)
		.getByRole("button", { exact: true, name: workspace })
		// With several workspaces the list below has a row with the same name.
		.first()
		.click();
	await page.getByRole("menuitem", { name: "Settings" }).waitFor();
}

const ERROR_ID = /^Error [2-9A-Z]{6}$/;

/** The error screen, after an error made on purpose. */
const problemScreen = async (page: Page): Promise<void> => {
	await page.getByRole("heading", { name: "Ground stopped working" }).waitFor();
	await page.getByText(ERROR_ID).waitFor();
};

/** Loads the page while one of its scripts is missing, once. */
const loadWithout = async (
	page: Page,
	lost: string,
	isLost: (url: string) => boolean,
	/** Whether the page cannot go on without it. */
	needed: boolean
): Promise<void> => {
	let missed = false;
	await page.evaluate(() => sessionStorage.removeItem("ground:reloads"));
	await page.route("**/_next/static/**/*.js", async (route) => {
		if (missed || !isLost(route.request().url())) {
			await route.fallback();
			return;
		}
		missed = true;
		await route.fulfill({ body: "Not found", status: 404 });
	});
	const again = needed
		? page.waitForRequest((request) => missed && request.isNavigationRequest())
		: undefined;
	await page.reload({ waitUntil: "commit" });
	await again;
	await page.getByRole("button", { name: "Page actions" }).click();
	await page.getByRole("menuitem", { name: "Export" }).waitFor();
	await page.unroute("**/_next/static/**/*.js");
	if (!missed) {
		throw new Error(`Nothing asked for ${lost}`);
	}
	process.stdout.write(`back without ${lost}\n`);
};

/**
 * Right after a release some new files are missing for a moment (#53). Loses
 * each script of the page once, then one that is fetched later, and expects the
 * app back by itself each time.
 */
const missingFiles = async (page: Page): Promise<void> => {
	await page.getByRole("button", { name: "Page actions" }).waitFor();
	const all = await page
		.locator("script[src]:not([nomodule])")
		.evaluateAll((found) => found.map((one) => (one as HTMLScriptElement).src));
	const html = await (await page.request.get(page.url())).text();
	/** In the page itself, and not added by another script. */
	const first = [...new Set(all)].filter((src) =>
		html.includes(`src="${new URL(src).pathname}`)
	);
	await page.addInitScript(() => {
		const { setTimeout: wait } = window;
		// The waits are real in the app and short here.
		window.setTimeout = ((run: TimerHandler, ms = 0) =>
			wait(run, [2000, 10_000, 40_000].includes(ms) ? 200 : ms)) as never;
	});
	for (const lost of first) {
		// biome-ignore lint/performance/noAwaitInLoops: one page loses one file at a time
		await loadWithout(page, lost, (url) => url === lost, true);
	}
	// What is fetched later can also be tried again without a reload.
	await loadWithout(page, "a later file", (url) => !first.includes(url), false);
};

/** The report of that error, and the file its stack leads back to. */
const problemReport = async (page: Page): Promise<void> => {
	await problemScreen(page);
	await page.getByRole("button", { name: "Report a problem" }).click();
	const report = await page.getByRole("dialog").locator("pre").innerText();
	const places = await trace("apps/web/out", report);
	process.stdout.write(`${report}\n\n${places.join("\n")}\n`);
	if (!places[0]?.includes("problem-watch.tsx")) {
		throw new Error("The stack does not lead back to problem-watch.tsx");
	}
};

const styled =
	(style: "inset" | "floating"): Scene["act"] =>
	async (page, { variant }) => {
		await writePages(page, variant);
		await page.evaluate((value) => {
			localStorage.setItem("ground:sidebar-style", value);
		}, style);
		await page.reload();
		await page.getByLabel("Page content").getByText("What changed").waitFor();
	};

/** A page with every block that used to carry a line: table, quote, divider, to-do, key. */
const BLOCKS_MD = [
	"# Blocks",
	"",
	"Press <kbd>Ctrl</kbd> <kbd>K</kbd> to search.",
	"",
	"> A quote sits apart from the text around it.",
	"",
	"- [ ] Draft the release notes",
	"- [x] Ship the build",
	"",
	"---",
	"",
	"| Model | Size | Use |",
	"| --- | --- | --- |",
	"| Search | 138 MB | Finds pages by meaning |",
	"| Voice | 80 MB | Dictation |",
	"| Large voice | 625 MB | Dictation, more accurate |",
	"",
	"```",
	"bun install",
	"```",
	"",
].join("\n");

export async function importPage(
	page: Page,
	variant: Variant,
	{ markdown, name, text }: { markdown: string; name: string; text: string }
): Promise<void> {
	await guideOpen(page);
	await openWorkspaceMenu(page, variant);
	await page.getByRole("menuitem", { name: "Import Markdown" }).click();
	await page.locator('input[type="file"][accept]').setInputFiles({
		buffer: Buffer.from(markdown),
		mimeType: "text/markdown",
		name: `${name}.md`,
	});
	await page.getByRole("button", { name: "Open imported pages" }).click();
	await page.getByLabel("Page content").getByText(text).waitFor();
	await page.mouse.move(900, 700);
}

const importBlocks = (page: Page, variant: Variant): Promise<void> =>
	importPage(page, variant, {
		markdown: BLOCKS_MD,
		name: "Blocks",
		text: "A quote sits",
	});

/** A page longer than the window, so it scrolls under the desktop title bar. */
export const LONG_MD = [
	"# Field notes",
	"",
	...Array.from({ length: 12 }, (_, index) => [
		`## Day ${index + 1}`,
		"",
		"The path follows the river for the first hour, then climbs through the pines. The light comes in low from the east and the ground is still wet from the night before.",
		"",
		"- [x] Water, map and a dry pair of socks",
		"- [ ] Photograph the bridge on the way back",
		"",
		"> The best view is a little before the top, not at it.",
		"",
		"Past the ridge the trees thin out and the whole valley opens up. Lunch on the flat rocks, then down the far side before the wind picks up.",
		"",
	]).flat(),
].join("\n");

const BAR_HEIGHT = 44;

const SUMMER = "2027-07-15T12:00:00";
const CHRISTMAS = "2027-12-18T12:00:00";

/**
 * Makes the page the desktop window, on a fixed day so the season in the title
 * bar does not depend on when the shots are taken. Holds after a reload.
 */
async function desktopWindow(page: Page, date: string): Promise<void> {
	await page.clock.setFixedTime(new Date(date));
	await page.addInitScript(() => {
		document.addEventListener("DOMContentLoaded", () => {
			document.documentElement.dataset.window = "controls";
		});
	});
	await page.reload();
}

/** What the season draws: its name, and how many particles are in sight. */
const seasonShown = (page: Page) =>
	page.evaluate(() => {
		const layer = document.querySelector<HTMLElement>(
			'[data-slot="seasonal-bar"]'
		);
		return layer
			? `${layer.dataset.season} ${layer.childElementCount} ${getComputedStyle(layer).display}`
			: "none";
	});

async function expectSeason(page: Page, wanted: string): Promise<void> {
	// The layer is a file of its own.
	await page.waitForTimeout(800);
	const found = await seasonShown(page);
	if (found !== wanted) {
		throw new Error(`The season is "${found}", not "${wanted}"`);
	}
}

/**
 * Christmas in the desktop title bar. It must not take clicks from the bar, be
 * gone with reduced motion, and stay away from the browser version.
 */
const christmasBar: Scene["act"] = async (page, { variant }) => {
	await writePages(page, variant);
	await page.clock.setFixedTime(new Date(CHRISTMAS));
	await page.reload();
	await page.getByLabel("Page content").getByText("What changed").waitFor();
	await expectSeason(page, "none");
	await desktopWindow(page, CHRISTMAS);
	await page.getByLabel("Page content").getByText("What changed").waitFor();
	await expectSeason(page, "christmas 30 block");
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expectSeason(page, "christmas 30 none");
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.getByRole("button", { name: "Page actions" }).click();
	await page.getByRole("menuitem", { name: "Export" }).waitFor();
	await page.keyboard.press("Escape");
	await page.mouse.move(900, 600);
};

/** The switch turns the season off and on; Preview shows another for a while. */
const seasonSettings: Scene["act"] = async (page, { variant }) => {
	await writePages(page, variant);
	await desktopWindow(page, CHRISTMAS);
	await page.getByLabel("Page content").getByText("What changed").waitFor();
	await openSettingsSection(page, variant, "General");
	const toggle = page.getByRole("switch", { name: "Seasonal effects" });
	await toggle.click();
	await expectSeason(page, "none");
	await page.getByRole("combobox", { name: "Season to preview" }).click();
	await page.getByRole("option", { name: "Halloween" }).click();
	await page.getByRole("button", { name: "Preview" }).click();
	await expectSeason(page, "halloween 30 block");
	await page.getByRole("button", { exact: true, name: "Preview" }).waitFor();
	await expectSeason(page, "none");
	await toggle.click();
	await expectSeason(page, "christmas 30 block");
	await page.getByRole("button", { name: "Preview" }).click();
	await page.getByRole("button", { name: "Previewing" }).waitFor();
};

/**
 * The desktop window in a browser: the page scrolls under the top bar. Fails
 * when the page does not reach the window's top edge or covers the bar's buttons.
 */
const titleBar =
	(style: "standard" | "inset"): Scene["act"] =>
	async (page, { variant }) => {
		await importPage(page, variant, {
			markdown: LONG_MD,
			name: "Field notes",
			text: "Day 12",
		});
		await page.evaluate((value) => {
			localStorage.setItem("ground:sidebar-style", value);
		}, style);
		await desktopWindow(page, SUMMER);
		await page.getByLabel("Page content").getByText("Day 12").waitFor();
		const problem = await page.evaluate((height) => {
			const column = document.querySelector('[data-slot="page-column"]');
			const scroller = document.querySelector('[data-slot="page-scroll"]');
			const bar = column?.querySelector(":scope > header");
			const title = document.querySelector('[aria-label="Page title"]');
			if (!(column && scroller && bar && title)) {
				return "no page column, scroller, bar or title";
			}
			const { top } = column.getBoundingClientRect();
			if (title.getBoundingClientRect().top < top + height) {
				return "the title starts under the bar";
			}
			if (scroller.getBoundingClientRect().top !== top) {
				return "the page does not reach the top edge";
			}
			if (bar.getBoundingClientRect().height !== height) {
				return `the bar is ${bar.getBoundingClientRect().height} px`;
			}
			scroller.scrollTop = 560;
			return null;
		}, BAR_HEIGHT);
		if (problem) {
			throw new Error(problem);
		}
		const covered = await page.evaluate(() =>
			[
				...document.querySelectorAll(
					'[data-slot="page-column"] > header button'
				),
			]
				.filter((button) => {
					const box = button.getBoundingClientRect();
					const hit = document.elementFromPoint(
						box.left + box.width / 2,
						box.top + box.height / 2
					);
					return box.width > 0 && !button.contains(hit);
				})
				.map((button) => button.ariaLabel ?? button.textContent)
		);
		if (covered.length > 0) {
			throw new Error(`covered: ${covered.join(", ")}`);
		}
	};

async function openSettingsSection(
	page: Page,
	variant: Variant,
	name: string,
	workspace?: string
): Promise<void> {
	await openWorkspaceMenu(page, variant, workspace);
	await page.getByRole("menuitem", { name: "Settings" }).click();
	await page.locator(':text("General"):visible').first().waitFor();
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.getByRole("button", { exact: true, name })
		.click();
	await page.waitForTimeout(300);
}

/**
 * A database the way an opened folder brings it (docs/format.md, Databases):
 * Ground's own public issues as rows, with the tracker's kind of views.
 */
const DB_TITLE = "Ground issues";

interface Issue {
	area: string[];
	number: number;
	opened: string;
	priority: string | null;
	state: "Open" | "In progress" | "Done";
	title: string;
	type: string;
}

const ISSUES: Issue[] = [
	{
		area: ["Database"],
		number: 1,
		opened: "2026-12-14",
		priority: "High",
		state: "In progress",
		title: "Ship databases (milestone M2) so the tracker opens in Ground",
		type: "Feature",
	},
	{
		area: ["Infra"],
		number: 2,
		opened: "2026-12-14",
		priority: "High",
		state: "Open",
		title: "Move Ground to Azure",
		type: "Chore",
	},
	{
		area: ["Desktop", "Installer"],
		number: 3,
		opened: "2026-12-14",
		priority: "High",
		state: "In progress",
		title: "Installers and auto updates with Restart to update",
		type: "Feature",
	},
	{
		area: ["Docs"],
		number: 4,
		opened: "2026-12-14",
		priority: "High",
		state: "In progress",
		title: "README with banner and up-to-date docs",
		type: "Docs",
	},
	{
		area: ["Desktop"],
		number: 5,
		opened: "2026-12-14",
		priority: "High",
		state: "In progress",
		title: "Flow audit for Ground",
		type: "Test",
	},
	{
		area: ["CI"],
		number: 6,
		opened: "2026-12-14",
		priority: "High",
		state: "In progress",
		title: "Land unmerged branches (ground)",
		type: "Chore",
	},
	{
		area: ["Database"],
		number: 7,
		opened: "2026-12-15",
		priority: "High",
		state: "In progress",
		title:
			"Notion-style database views (board, list, gallery, calendar, timeline, map)",
		type: "Feature",
	},
	{
		area: ["Editor"],
		number: 8,
		opened: "2026-12-15",
		priority: "Medium",
		state: "Open",
		title: "Unsplash covers for page banners",
		type: "Feature",
	},
	{
		area: ["Desktop"],
		number: 10,
		opened: "2026-12-15",
		priority: "Medium",
		state: "In progress",
		title:
			"Issue tracing for Ground: error ids, error reports and desktop crash logs",
		type: "Feature",
	},
	{
		area: ["Docs"],
		number: 11,
		opened: "2026-12-15",
		priority: "Medium",
		state: "Done",
		title: "beUI download button on Ground's downloads",
		type: "Feature",
	},
	{
		area: ["Editor"],
		number: 12,
		opened: "2026-12-15",
		priority: "Medium",
		state: "Done",
		title: "State survives Back, Forward and reload; search opens on phones",
		type: "Bug",
	},
	{
		area: ["Desktop", "Installer"],
		number: 13,
		opened: "2026-12-15",
		priority: "Critical",
		state: "Done",
		title: 'Windows installer 0.2.2 fails: NSIS "Error launching installer"',
		type: "Bug",
	},
	{
		area: ["Desktop", "Installer"],
		number: 14,
		opened: "2026-12-15",
		priority: "High",
		state: "Done",
		title:
			"ground-windows-x64.exe shows Bun's icon and name instead of Ground's",
		type: "Bug",
	},
	{
		area: ["Installer"],
		number: 17,
		opened: "2026-12-15",
		priority: "Low",
		state: "Open",
		title: "Windows setup window lingers over the app after Finish",
		type: "Bug",
	},
];

const options = (names: [string, string][]) =>
	names.map(([name, color]) => ({
		color,
		id: name.toLowerCase().replace(/\W+/g, "-"),
		name,
	}));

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
				["Chore", "gray"],
				["Docs", "purple"],
				["Test", "green"],
			]),
			type: "select",
		},
		{
			id: "area",
			name: "Area",
			options: options([
				["Database", "brand"],
				["Desktop", "blue"],
				["Installer", "orange"],
				["Docs", "purple"],
				["Editor", "pink"],
				["Infra", "gray"],
				["CI", "green"],
			]),
			type: "multi-select",
		},
		{ id: "opened", name: "Opened", type: "date" },
		{ id: "number", name: "Number", type: "number" },
		{ id: "issue", name: "Issue", type: "url" },
	],
	views: [
		{
			filter: {
				conditions: [
					{ operator: "not-equals", property: "state", value: "Done" },
				],
				op: "and",
			},
			id: "open",
			name: "Open",
			sorts: [{ direction: "desc", property: "number" }],
			type: "table",
		},
		{ groupBy: "state", id: "board", name: "Board", type: "board" },
		{ id: "list", name: "List", type: "list" },
		{ id: "all", name: "All", type: "table" },
	],
};

/** A title as a file name (docs/format.md, Titles and file names). */
const fileStem = (title: string): string =>
	title
		.replace(/[\\/:*?"<>|#^[\]]/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^[\s.]+|[\s.]+$/g, "");

const issueNote = (issue: Issue): [string, string] => {
	const stem = fileStem(issue.title);
	const values: Record<string, unknown> = {
		Area: issue.area,
		Issue: `https://github.com/jiaweing/ground/issues/${issue.number}`,
		Number: issue.number,
		Opened: issue.opened,
		Priority: issue.priority,
		State: issue.state,
		Type: issue.type,
		...(stem === issue.title ? {} : { title: issue.title }),
	};
	const yaml = Object.entries(values)
		.filter(([, value]) => value !== null)
		.map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
		.join("\n");
	return [`${DB_TITLE}/${stem}.md`, `---\n${yaml}\n---\n`];
};

const DB_FILES: WorkspaceFile[] = [
	[
		`${DB_TITLE}.md`,
		`---\nid: groundissues\ndatabase: ${JSON.stringify(DB_SCHEMA)}\n---\nThe public issues of Ground on GitHub.\n`,
	],
	...ISSUES.map(issueNote),
];

const openDatabase = (page: Page, view: string): Promise<void> =>
	openDatabaseFiles(page, DB_TITLE, DB_FILES, view);

const chip = (page: Page, text: string) =>
	dbArea(page).getByRole("button", { exact: true, name: text });

async function expectChips(page: Page, texts: string[]): Promise<void> {
	await page.waitForTimeout(200);
	const shown = await dbArea(page)
		.locator("div.pb-2 > button.rounded-full")
		.allTextContents();
	const missing = texts.filter((text) => !shown.includes(text));
	const extra = shown.filter((text) => !texts.includes(text));
	if (missing.length > 0 || extra.length > 0) {
		throw new Error(
			`Rule chips: expected [${texts.join(", ")}], found [${shown.join(", ")}]`
		);
	}
}

/**
 * On phones every popover and menu opens as a bottom drawer: at most half the
 * screen high, or nearly all of it once pulled up or typed in, on the bottom
 * edge, its content scrolling inside.
 */
async function expectDrawer(page: Page, variant: Variant): Promise<void> {
	if (!variant.mobile) {
		return;
	}
	await page.waitForTimeout(400);
	const found = await page.evaluate(() => {
		const panels = [
			...document.querySelectorAll<HTMLElement>('[data-phone-drawer~="panel"]'),
		].filter((panel) => panel.getClientRects().length > 0);
		return panels.map((panel) => {
			const rect = panel.getBoundingClientRect();
			return {
				bottom: rect.bottom,
				height: rect.height,
				left: rect.left,
				most: window.innerHeight * (panel.dataset.phoneSize ? 0.94 : 0.5),
				overflow: getComputedStyle(panel).overflowY,
				right: rect.right,
				screen: window.innerHeight,
				width: window.innerWidth,
			};
		});
	});
	const last = found.at(-1);
	if (!last) {
		throw new Error("No drawer is open");
	}
	const problems = [
		last.height > last.most + 1 &&
			`${Math.round(last.height)}px high on a ${last.screen}px screen`,
		last.screen - last.bottom > 24 &&
			`${Math.round(last.screen - last.bottom)}px above the bottom edge`,
		(last.left > 16 || last.width - last.right > 16) &&
			"not the width of the screen",
		!["auto", "scroll"].includes(last.overflow) &&
			`overflow-y is ${last.overflow}`,
	].filter(Boolean);
	if (problems.length > 0) {
		throw new Error(`The drawer is wrong: ${problems.join(", ")}`);
	}
}

/** The row titles in the order the open view shows them. */
const rowOrder = (page: Page, titles: string[]): Promise<number[]> =>
	Promise.all(
		titles.map(async (title) => {
			const box = await dbArea(page)
				.getByText(title, { exact: true })
				.first()
				.boundingBox();
			if (!box) {
				throw new Error(`The row "${title}" is not shown`);
			}
			return box.y;
		})
	);

const DATABASE_SCENES: Scene[] = [
	{
		act: (page) => openDatabase(page, "all"),
		fresh: true,
		name: "db-table",
	},
	{
		act: async (page) => {
			await openDatabase(page, "board");
			await dbArea(page)
				.getByText("In progress", { exact: true })
				.first()
				.waitFor();
		},
		fresh: true,
		name: "db-board",
	},
	{
		act: async (page) => {
			await openDatabase(page, "list");
			await dbArea(page).getByText("14 rows").waitFor();
		},
		fresh: true,
		name: "db-list",
	},
	{
		// A filter made in the popover is written to the note and is still
		// there after a reload.
		act: async (page, { variant }) => {
			await openDatabase(page, "all");
			await dbArea(page).getByRole("button", { name: "Filter" }).click();
			await expectDrawer(page, variant);
			await page.getByRole("button", { name: "Add filter" }).click();
			await page.getByRole("textbox", { name: "Value" }).fill("Windows");
			await chip(page, "Item contains Windows").waitFor();
			await page.keyboard.press("Escape");
			await page.waitForTimeout(800);
			await page.reload();
			await chip(page, "Item contains Windows").waitFor();
			await expectView(page, "All");
			await expectChips(page, ["Item contains Windows"]);
			const left = await dbArea(page)
				.getByText("Move Ground to Azure", { exact: true })
				.count();
			if (left > 0) {
				throw new Error("The filter let a row through after the reload");
			}
			await dbArea(page)
				.getByText("Windows setup window lingers over the app after Finish", {
					exact: true,
				})
				.first()
				.waitFor();
			await chip(page, "Item contains Windows").click();
			await page.getByRole("button", { name: "Add filter" }).waitFor();
			await expectDrawer(page, variant);
		},
		fresh: true,
		name: "db-filter",
	},
	{
		// A sort made in the popover orders the rows and survives a reload.
		act: async (page, { variant }) => {
			await openDatabase(page, "all");
			await dbArea(page).getByRole("button", { name: "Sort" }).click();
			await page.getByRole("button", { name: "Add sort" }).click();
			await page.getByRole("combobox", { name: "Direction" }).click();
			await expectDrawer(page, variant);
			await page.getByRole("option", { name: "Descending" }).click();
			await chip(page, "Item descending").waitFor();
			await page.keyboard.press("Escape");
			await page.waitForTimeout(800);
			await page.reload();
			await chip(page, "Item descending").waitFor();
			await expectChips(page, ["Item descending"]);
			const [first, second] = await rowOrder(page, [
				"Windows setup window lingers over the app after Finish",
				"Unsplash covers for page banners",
			]);
			if (!(first !== undefined && second !== undefined && first < second)) {
				throw new Error("The rows are not in descending order after a reload");
			}
			await chip(page, "Item descending").click();
			await page.getByRole("button", { name: "Add sort" }).waitFor();
			await expectDrawer(page, variant);
			const clipped = await page
				.getByRole("combobox", { name: "Direction" })
				.evaluate((box) =>
					[box, ...box.querySelectorAll<HTMLElement>("*")].some(
						(node) => node.scrollWidth > node.clientWidth + 1
					)
				);
			if (clipped) {
				throw new Error("The sort direction is cut off");
			}
		},
		fresh: true,
		name: "db-sort",
	},
	{
		// Back and Forward walk the views picked, each with its own rules, and
		// come back to the right view after opening a row.
		act: async (page) => {
			await openDatabase(page, "all");
			await expectChips(page, []);
			await viewTab(page, "Board").click();
			await expectView(page, "Board");
			await viewTab(page, "Open").click();
			await expectView(page, "Open");
			await expectChips(page, ["State is not Done", "Number descending"]);
			await page.goBack();
			await expectView(page, "Board");
			await page.goBack();
			await expectView(page, "All");
			await expectChips(page, []);
			await page.goForward();
			await page.goForward();
			await expectView(page, "Open");
			await expectChips(page, ["State is not Done", "Number descending"]);
			await viewTab(page, "List").click();
			await expectView(page, "List");
			await dbArea(page)
				.getByRole("button", { name: "Move Ground to Azure" })
				.click();
			await page
				.locator("header")
				.getByText("Move Ground to Azure")
				.first()
				.waitFor();
			if (new URL(page.url()).searchParams.has("view")) {
				throw new Error("A row page kept the database's view in its address");
			}
			await page.goBack();
			await dbArea(page).getByText("14 rows").waitFor();
			await expectView(page, "List");
			await page.goBack();
			await expectView(page, "Open");
			await expectChips(page, ["State is not Done", "Number descending"]);
			await page.mouse.move(2, 600);
		},
		fresh: true,
		name: "db-history",
	},
	{
		act: async (page, { variant }) => {
			await openDatabase(page, "board");
			await dbArea(page).getByRole("button", { name: "View options" }).click();
			await page.getByRole("menuitem", { name: "Duplicate view" }).waitFor();
			await expectDrawer(page, variant);
		},
		fresh: true,
		name: "db-view-menu",
	},
	{
		// A card dragged to another column has that column's value, in its file
		// and after a reload.
		act: async (page, { variant: { mobile } }) => {
			await openDatabase(page, "board");
			const column = (name: string) =>
				dbArea(page).locator(`section[aria-label="${name}"]`);
			const path = `${DB_TITLE}/Move Ground to Azure.md`;
			const card = `[data-drag-row="${path}"]`;
			await column("Open").locator(card).scrollIntoViewIfNeeded();
			const from = await middleOf(column("Open").locator(card));
			await drag(page, mobile, from, () => middleOf(column("In progress")));
			await column("In progress").locator(card).waitFor();
			await saved(page);
			await expectInFile(page, path, "State: In progress");
			await page.reload();
			await column("In progress").locator(card).scrollIntoViewIfNeeded();
		},
		fresh: true,
		name: "db-board-drag",
	},
	{
		// Every kind of view works on a database that was not made for it: what
		// it goes by is added, and all of it is there after a reload.
		act: async (page) => {
			await openDatabase(page, "all");
			const names = ["Gallery", "Calendar", "Timeline", "Map"];
			for (const name of names) {
				// biome-ignore lint/performance/noAwaitInLoops: one view after another
				await dbArea(page).getByRole("button", { name: "Add a view" }).click();
				await page.getByRole("menuitem", { exact: true, name }).click();
				await viewTab(page, name).waitFor();
				await saved(page);
			}
			await page.reload();
			for (const name of names) {
				// biome-ignore lint/performance/noAwaitInLoops: one view after another
				await viewTab(page, name).waitFor();
			}
			await expectInFile(page, `${DB_TITLE}.md`, "End date");
			await expectInFile(page, `${DB_TITLE}.md`, "place");
			await expectInFile(page, `${DB_TITLE}.base`, "# Written by Ground");
			await viewTab(page, "Timeline").click();
			await dbArea(page).locator("[data-bar]").first().waitFor();
		},
		fresh: true,
		name: "db-add-views",
	},
];

/** Folders of notes to open as workspaces: the folder, then each note with its text. */
const FOLDERS: Record<string, [string, string][]> = {
	"Field notes": [
		[
			"River path.md",
			"The path follows the river for the first hour, then climbs through the pines.\n\n- Water and a map\n- A dry pair of socks\n",
		],
		["Ridge.md", "Lunch on the flat rocks, then down the far side.\n"],
	],
	Recipes: [
		[
			"Bread.md",
			"---\nicon: 🍞\n---\n## Ingredients\n\n- 500 g strong flour\n- 350 g water\n- 10 g salt\n- 5 g dry yeast\n\n## Method\n\n1. Mix, then leave for 30 minutes.\n2. Fold four times over two hours.\n3. Bake at 230 °C for 40 minutes.\n",
		],
		["Bread/Sourdough.md", "Feed the starter the night before.\n"],
		["Lemon cake.md", "---\nicon: 🍋\n---\nTwo lemons, zest and juice.\n"],
		["Tomato soup.md", "Roast the tomatoes first.\n"],
	],
};

interface PickWindow extends Window {
	showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
}

/**
 * Stands in for the system folder dialog, which a test cannot click: it
 * answers with the folder named in `shots:pick`, kept beside Ground's own
 * pages in the browser's storage. `shots:slow` makes each note in an opened
 * folder take that many milliseconds to read.
 */
async function fakePicker(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const slow = Number(localStorage.getItem("shots:slow"));
		if (slow > 0) {
			const read = FileSystemFileHandle.prototype.getFile;
			FileSystemFileHandle.prototype.getFile = async function getFile() {
				await new Promise((resolve) => setTimeout(resolve, slow));
				return read.call(this);
			};
		}
		(window as PickWindow).showDirectoryPicker = async () => {
			const origin = await navigator.storage.getDirectory();
			const disk = await origin.getDirectoryHandle("disk");
			return disk.getDirectoryHandle(localStorage.getItem("shots:pick") ?? "");
		};
	});
}

async function writeFolder(
	page: Page,
	folder: string,
	notes: [string, string][]
): Promise<void> {
	await page.evaluate(
		async ([name, files]) => {
			const origin = await navigator.storage.getDirectory();
			const disk = await origin.getDirectoryHandle("disk", { create: true });
			const root = await disk.getDirectoryHandle(name, { create: true });
			const write = async ([path, text]: [string, string]) => {
				const parts = path.split("/");
				const file = parts.pop() as string;
				let dir = root;
				for (const part of parts) {
					// biome-ignore lint/performance/noAwaitInLoops: each folder holds the next
					dir = await dir.getDirectoryHandle(part, { create: true });
				}
				const handle = await dir.getFileHandle(file, { create: true });
				const writable = await handle.createWritable();
				await writable.write(text);
				await writable.close();
			};
			for (let start = 0; start < files.length; start += 100) {
				// biome-ignore lint/performance/noAwaitInLoops: a hundred files open at a time
				await Promise.all(files.slice(start, start + 100).map(write));
			}
		},
		[folder, notes] as const
	);
}

const pickNext = (page: Page, folder: string): Promise<void> =>
	page.evaluate((name) => localStorage.setItem("shots:pick", name), folder);

/** A fresh Ground with the folders written, and the stand-in folder dialog. */
async function withFolders(page: Page): Promise<void> {
	await fakePicker(page);
	// A reload in the middle of writing the guide would leave it empty.
	await guideOpen(page);
	await page.reload();
	await guideOpen(page);
	for (const [folder, notes] of Object.entries(FOLDERS)) {
		// biome-ignore lint/performance/noAwaitInLoops: one folder at a time
		await writeFolder(page, folder, notes);
	}
}

/** Opens a folder from the workspace menu of the open workspace. */
async function openFolder(
	page: Page,
	variant: Variant,
	folder: string,
	from?: string
): Promise<void> {
	await pickNext(page, folder);
	await openWorkspaceMenu(page, variant, from);
	await page.getByRole("menuitem", { name: "Open a Markdown folder" }).click();
}

/** Waits until a page of a workspace is open, with both in the address. */
async function expectPage(
	page: Page,
	{ path, text, workspace }: { path: string; text: string; workspace: string }
): Promise<void> {
	await page.getByLabel("Page content").getByText(text).first().waitFor();
	await page.waitForFunction(
		([wantedPath, wantedWorkspace]) => {
			const params = new URLSearchParams(window.location.search);
			return (
				params.get("page") === wantedPath &&
				(params.get("workspace") ?? "") === wantedWorkspace
			);
		},
		[path, workspace] as const,
		{ timeout: 10_000 }
	);
}

const BREAD = { path: "Bread.md", text: "strong flour", workspace: "Recipes" };
const RIDGE = {
	path: "Ridge.md",
	text: "Lunch on the flat",
	workspace: "Field notes",
};
const GUIDE = { path: "Getting started.md", text: "Try it", workspace: "" };

/** Both folders opened one after the other, then the walk through the history and a reload. */
async function severalWorkspaces(page: Page, variant: Variant): Promise<void> {
	await withFolders(page);
	await openFolder(page, variant, "Field notes");
	await expectPage(page, RIDGE);
	await openFolder(page, variant, "Recipes", "Field notes");
	await expectPage(page, BREAD);
	await page.goBack();
	await expectPage(page, RIDGE);
	await page.goBack();
	await expectPage(page, GUIDE);
	await page.goForward();
	await expectPage(page, RIDGE);
	await page.goForward();
	await expectPage(page, BREAD);
	await page.reload();
	await expectPage(page, BREAD);
	// The address alone opens it too, and without one the last used opens.
	await page.goto(new URL("/", page.url()).href);
	await expectPage(page, BREAD);
	// What is written in one workspace stays in it.
	await page.getByLabel("Page content").getByText("strong flour").click();
	await page.keyboard.press("End");
	await page.keyboard.type(", sifted");
	await openWorkspaceMenu(page, variant, "Recipes");
	await page.getByRole("menuitemradio", { name: "Field notes" }).click();
	await expectPage(page, RIDGE);
	await page.goBack();
	await expectPage(page, { ...BREAD, text: "strong flour, sifted" });
	const files = await page.evaluate(async () => {
		const origin = await navigator.storage.getDirectory();
		const disk = await origin.getDirectoryHandle("disk");
		const found: string[] = [];
		const notes = await disk.getDirectoryHandle("Field notes");
		for await (const name of (
			notes as unknown as { keys: () => AsyncIterable<string> }
		).keys()) {
			found.push(name);
		}
		const recipes = await disk.getDirectoryHandle("Recipes");
		const bread = await recipes.getFileHandle("Bread.md");
		return {
			notes: found.sort().join(),
			saved: (await (await bread.getFile()).text()).includes("flour, sifted"),
		};
	});
	if (files.notes !== "Ridge.md,River path.md" || !files.saved) {
		throw new Error(`A note was saved in the wrong folder: ${files.notes}`);
	}
	await page.mouse.move(900, 700);
}

/** The screen while a big folder opens, after Cancel went back once. */
async function openingFolder(page: Page, variant: Variant): Promise<void> {
	await withFolders(page);
	await writeFolder(page, "Archive", manyNotes(1200));
	await page.evaluate(() => localStorage.setItem("shots:slow", "400"));
	await page.reload();
	await guideOpen(page);
	await openFolder(page, variant, "Archive");
	const status = page.getByRole("status").filter({ hasText: "Opening" });
	await status.waitFor();
	await page.getByRole("button", { name: "Cancel" }).click();
	await expectPage(page, GUIDE);
	await status.waitFor({ state: "detached" });
	// A folder added by that opening is off the list again.
	await openFolder(page, variant, "Archive");
	await page.getByText(COUNT_TEXT).waitFor();
}

const COUNT_TEXT = /^\d[\d,]* pages$/;
const LONG_COUNT = 5000;
const DAY_MS = 86_400_000;

/** A journal, one note a day. */
const manyNotes = (count: number): [string, string][] =>
	Array.from({ length: count }, (_, index) => [
		`${new Date(Date.UTC(2013, 0, 1) + index * DAY_MS).toISOString().slice(0, 10)}.md`,
		"Walked before breakfast.\n",
	]);

/** 5,000 pages: how long the folder takes, and that only the rows near the view are drawn. */
async function longList(page: Page, variant: Variant): Promise<void> {
	await withFolders(page);
	await writeFolder(page, "Journal", manyNotes(LONG_COUNT));
	await page.evaluate(() => {
		const gaps: number[] = [];
		let last = performance.now();
		const tick = () => {
			const now = performance.now();
			gaps.push(now - last);
			last = now;
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		Object.assign(window, { gaps });
	});
	const start = Date.now();
	await openFolder(page, variant, "Journal");
	await page.getByLabel("Page content").getByText("Walked before").waitFor();
	const took = Date.now() - start;
	const longest = await page.evaluate(() =>
		Math.max(...(window as unknown as { gaps: number[] }).gaps)
	);
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
	const list = sidebar(page, variant);
	await list.getByText("2013-01-03").waitFor();
	await list.getByText("2013-01-03").hover();
	await page.mouse.wheel(0, 60_000);
	await page.waitForTimeout(300);
	const rows = await list.getByText(DAY_TEXT).count();
	process.stdout.write(
		`long list ${variant.name}: opened in ${took} ms, longest pause ${Math.round(longest)} ms, ${rows} rows drawn\n`
	);
	if (rows === 0 || rows > 200) {
		throw new Error(`${rows} of ${LONG_COUNT} rows are drawn`);
	}
}

const DAY_TEXT = /^20\d\d-\d\d-\d\d$/;

const WORKSPACE_SCENES: Scene[] = [
	{
		act: (page, { variant }) => openingFolder(page, variant),
		fresh: true,
		name: "opening-folder",
	},
	{
		act: (page, { variant }) => severalWorkspaces(page, variant),
		fresh: true,
		name: "workspace-folder",
	},
	{
		act: async (page, { variant }) => {
			await severalWorkspaces(page, variant);
			await openWorkspaceMenu(page, variant, "Recipes");
		},
		fresh: true,
		name: "workspaces-menu",
	},
	{
		act: async (page, { variant }) => {
			await severalWorkspaces(page, variant);
			await page.keyboard.press("ControlOrMeta+k");
			await page.keyboard.type("switch");
			await page.getByText("Switch to Field notes").waitFor();
		},
		fresh: true,
		name: "workspaces-palette",
	},
	{
		act: async (page, { variant }) => {
			await severalWorkspaces(page, variant);
			await openSettingsSection(page, variant, "Workspaces", "Recipes");
			await page.getByText("Open now").waitFor();
		},
		fresh: true,
		name: "settings-workspaces",
	},
	{
		act: async (page, { variant }) => {
			await severalWorkspaces(page, variant);
			await openSettingsSection(page, variant, "Workspaces", "Recipes");
			// The open folder goes off the list: Ground's own pages open.
			await page
				.getByRole("button", { name: "Remove from list" })
				.last()
				.click();
			await page.getByText("Recipes is off the list.").waitFor();
			await page.reload();
			await page.getByLabel("Page content").getByText("Try it").waitFor();
			await openWorkspaceMenu(page, variant);
			const left = await page.getByRole("menuitemradio").allTextContents();
			if (left.join() !== "Ground,Field notes") {
				throw new Error(`The list is ${left.join()}`);
			}
		},
		fresh: true,
		name: "workspace-removed",
	},
	{
		act: (page, { variant }) => longList(page, variant),
		fresh: true,
		name: "long-list",
	},
];

/** The workspaces in the sidebar: switching, taking one off the list and closing the part. */
async function sidebarWorkspaces(
	page: Page,
	variant: Variant,
	style: "standard" | "inset" | "floating" = "standard"
): Promise<void> {
	await severalWorkspaces(page, variant);
	await page.evaluate((value) => {
		localStorage.setItem("ground:sidebar-style", value);
	}, style);
	await page.reload();
	await expectPage(page, { ...BREAD, text: "strong flour, sifted" });
	const list = sidebar(page, variant).getByRole("list", { name: "Workspaces" });
	// Each workspace comes back on the page it had open.
	await openDrawer(page, variant);
	await list.getByRole("button", { exact: true, name: "Field notes" }).click();
	await expectPage(page, RIDGE);
	await openDrawer(page, variant);
	await list.getByRole("button", { exact: true, name: "Recipes" }).click();
	await expectPage(page, { ...BREAD, text: "strong flour, sifted" });
	await openDrawer(page, variant);
	await list.locator('[aria-current="true"]').getByText("Recipes").waitFor();
	const header = sidebar(page, variant).getByRole("button", {
		exact: true,
		name: "Workspaces",
	});
	await header.click();
	await list.waitFor({ state: "detached" });
	await header.click();
	await list.waitFor();
	await page.mouse.move(900, 700);
}

const SIDEBAR_WORKSPACE_SCENES: Scene[] = [
	{
		act: (page, { variant }) => sidebarWorkspaces(page, variant),
		fresh: true,
		name: "sidebar-workspaces",
	},
	{
		act: (page, { variant }) => sidebarWorkspaces(page, variant, "inset"),
		fresh: true,
		name: "sidebar-workspaces-inset",
	},
	{
		act: (page, { variant }) => sidebarWorkspaces(page, variant, "floating"),
		fresh: true,
		name: "sidebar-workspaces-floating",
	},
	{
		act: async (page, { variant }) => {
			await sidebarWorkspaces(page, variant);
			const pages = sidebar(page, variant);
			await pages
				.getByRole("button", { name: "More for the workspace Field notes" })
				.click();
			await page.getByRole("menuitem", { name: "Remove from list" }).click();
			await page.getByText("Field notes is off the list.").waitFor();
			await pages
				.getByRole("button", { exact: true, name: "Field notes" })
				.waitFor({ state: "detached" });
		},
		fresh: true,
		name: "sidebar-workspace-removed",
	},
];

/** A folder with a few levels of pages, for the sidebar's tree, list and grid. */
const HANDBOOK: [string, string][] = [
	["Design.md", "---\nicon: 🎨\n---\nColour belongs to content.\n"],
	["Design/Colour.md", "One green, used sparingly.\n"],
	["Design/Type.md", "Two weights, regular and medium.\n"],
	["Engineering.md", "How the parts fit together.\n"],
	["Engineering/Architecture.md", "Files first, then the index.\n"],
	["Engineering/Architecture/File format.md", "Plain Markdown.\n"],
	["Engineering/Architecture/Sync engine.md", "Each note is a document.\n"],
	["Engineering/On call.md", "One week each.\n"],
	["Engineering/Release checklist.md", "Build, test, publish.\n"],
	["People/Onboarding.md", "---\nicon: 👋\n---\nThe first week.\n"],
	["People/Time off.md", "Ask a week ahead.\n"],
	["Roadmap.md", "---\nicon: 🧭\n---\nWhat comes next.\n"],
];
const SYNC = {
	path: "Engineering/Architecture/Sync engine.md",
	text: "Each note",
	workspace: "Handbook",
};

const openDrawer = async (page: Page, variant: Variant): Promise<void> => {
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
};

/** The Handbook folder in its tree, open on a page three levels down. */
async function openHandbook(page: Page, variant: Variant): Promise<void> {
	await withFolders(page);
	await writeFolder(page, "Handbook", HANDBOOK);
	await openFolder(page, variant, "Handbook");
	await page.getByLabel("Page content").getByText("Colour belongs").waitFor();
	await openDrawer(page, variant);
	const pages = sidebar(page, variant);
	await pages.getByRole("button", { name: "Expand Engineering" }).click();
	await pages.getByRole("button", { name: "Expand Architecture" }).click();
	await pages.getByRole("button", { exact: true, name: "Sync engine" }).click();
	await expectPage(page, SYNC);
	await openDrawer(page, variant);
	await page.mouse.move(900, 600);
	await page.waitForTimeout(600);
}

async function chooseView(
	page: Page,
	variant: Variant,
	view: "Grid" | "List" | "Tree"
): Promise<void> {
	await sidebar(page, variant)
		.getByRole("button", { name: "Page view" })
		.click();
	await page.getByRole("menuitemradio", { name: view }).click();
	await page.getByRole("menuitemradio", { name: view }).waitFor({
		state: "detached",
	});
}

/** Waits until the sidebar row with the focus is `title`. */
const expectFocus = async (page: Page, title: string): Promise<void> => {
	await page.waitForFunction(
		(wanted) =>
			document.activeElement
				?.closest("[data-tree-path]")
				?.querySelector("[data-row-main]")
				// An emoji icon is text before the title.
				?.textContent?.endsWith(wanted) === true,
		title,
		{ timeout: 3000 }
	);
};

/** In and out of pages in the list and the grid, by keyboard, click and drag. */
async function walkViews(page: Page, variant: Variant): Promise<void> {
	await openHandbook(page, variant);
	const pages = sidebar(page, variant);
	const row = (title: string) =>
		pages.locator("[data-row-main]").filter({ hasText: title });
	const inside = (title: string) =>
		pages.getByRole("button", { name: `Show what is inside ${title}` });
	await chooseView(page, variant, "List");
	await row("File format").waitFor();
	await row("Sync engine").focus();
	await page.keyboard.press("ArrowLeft");
	await expectFocus(page, "Architecture");
	await page.keyboard.press("ArrowRight");
	await expectFocus(page, "File format");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowLeft");
	await expectFocus(page, "Engineering");
	await chooseView(page, variant, "Grid");
	await row("Design").focus();
	await page.keyboard.press("ArrowRight");
	await expectFocus(page, "Engineering");
	await page.keyboard.press("End");
	await expectFocus(page, "Roadmap");
	await page.keyboard.press("Home");
	await expectFocus(page, "Design");
	await page.keyboard.press("ArrowDown");
	// Two tiles side by side, or three in the phone's drawer.
	await expectFocus(page, variant.mobile ? "Roadmap" : "People");
	await page.keyboard.press("Home");
	await expectFocus(page, "Design");
	if (!variant.mobile) {
		// Onto a tile goes inside it; onto the back row comes out again.
		await row("Roadmap").dragTo(row("Design"));
		await inside("Design").getByText("3").waitFor();
		await inside("Design").click();
		await row("Colour").waitFor();
		await row("Roadmap").dragTo(
			pages.getByRole("button", { name: "Back to all pages" })
		);
		await row("Roadmap").waitFor({ state: "detached" });
		await pages.getByRole("button", { name: "Back to all pages" }).click();
		await inside("Design").getByText("2").waitFor();
	}
	// Opening a page shows the level it is in, also after a reload.
	await inside("People").click();
	await row("Time off").click();
	await page.getByLabel("Page content").getByText("Ask a week").waitFor();
	await page.reload();
	await page.getByLabel("Page content").getByText("Ask a week").waitFor();
	await openDrawer(page, variant);
	await row("Onboarding").waitFor();
	await pages.getByRole("button", { name: "Back to all pages" }).waitFor();
	await page.mouse.move(900, 600);
}

const VIEW_SCENES: Scene[] = [
	{
		act: (page, { variant }) => openHandbook(page, variant),
		fresh: true,
		name: "pages-tree",
	},
	{
		act: async (page, { variant }) => {
			await openHandbook(page, variant);
			await sidebar(page, variant)
				.getByRole("button", { name: "Page view" })
				.click();
			await page.getByRole("menuitemradio", { name: "Grid" }).waitFor();
		},
		fresh: true,
		name: "pages-view-menu",
	},
	{
		act: async (page, { variant }) => {
			await openHandbook(page, variant);
			await chooseView(page, variant, "List");
			await sidebar(page, variant)
				.getByRole("button", { name: "Back to Engineering" })
				.click();
			await page.mouse.move(900, 600);
		},
		fresh: true,
		name: "pages-list",
	},
	{
		act: async (page, { variant }) => {
			await openHandbook(page, variant);
			await chooseView(page, variant, "Grid");
			const pages = sidebar(page, variant);
			await pages.getByRole("button", { name: "Back to Engineering" }).click();
			await pages.getByRole("button", { name: "Back to all pages" }).click();
			await page.mouse.move(900, 600);
		},
		fresh: true,
		name: "pages-grid",
	},
	{
		act: (page, { variant }) => walkViews(page, variant),
		fresh: true,
		name: "pages-walk",
	},
	{
		act: async (page, { variant }) => {
			await page.evaluate(() =>
				localStorage.setItem("ground:pages-view", "grid")
			);
			await longList(page, variant);
		},
		fresh: true,
		name: "long-grid",
	},
];

/** The folder of the file scenes: one page, and a file of each kind beside it. */
const TRIP: [string, string][] = [
	[
		"Trip plan.md",
		`---
icon: 🧭
---
Three days on the coast. The [guide](<Coast guide.pdf>) has the walks and [[Budget.xlsx]] the costs.

![Coast guide.pdf](<Coast guide.pdf>)

![Walking weekend.docx](<Walking weekend.docx>)

![Harbour](Harbour.png)
`,
	],
	["Trip plan/Day one.md", "Harbour to lighthouse, six kilometres.\n"],
];
const READY = '[data-slot="file-view"][data-state="ready"]';
const CARD = '[data-slot="file-view"][data-state="card"]';
const PLAN = { path: "Trip plan.md", text: "Three days", workspace: "Trip" };

async function writeSamples(page: Page, folder: string): Promise<void> {
	const files = await sampleFiles(page);
	await page.evaluate(
		async ([name, all]) => {
			const origin = await navigator.storage.getDirectory();
			const disk = await origin.getDirectoryHandle("disk", { create: true });
			const root = await disk.getDirectoryHandle(name, { create: true });
			await Promise.all(
				Object.entries(all).map(async ([entry, data]) => {
					const handle = await root.getFileHandle(entry, { create: true });
					const writable = await handle.createWritable();
					await writable.write(
						Uint8Array.from(atob(data), (each) => each.charCodeAt(0))
					);
					await writable.close();
				})
			);
		},
		[folder, files] as const
	);
}

/** The Trip folder open on its page. */
async function openTrip(page: Page, variant: Variant): Promise<void> {
	await withFolders(page);
	await writeFolder(page, "Trip", TRIP);
	await writeSamples(page, "Trip");
	await openFolder(page, variant, "Trip");
	await expectPage(page, PLAN);
}

/** Opens a file from its row in the sidebar and waits until it shows. */
async function openFile(
	page: Page,
	variant: Variant,
	name: string,
	state = READY
): Promise<void> {
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
	await sidebar(page, variant)
		.getByRole("button", { exact: true, name })
		.click();
	await page.locator(state).waitFor();
	await page.mouse.move(900, 450);
	await page.waitForTimeout(600);
}

const file = (
	name: string,
	path: string,
	after?: (page: Page, variant: Variant) => Promise<void>,
	state?: string
): Scene => ({
	act: async (page, { variant }) => {
		await openTrip(page, variant);
		await openFile(page, variant, path, state);
		await after?.(page, variant);
	},
	fresh: true,
	name,
});

const bar = (page: Page) => page.getByRole("toolbar", { name: "View" });

/**
 * A file in the desktop window, scrolled a little. Its own scroll area reaches
 * the window's top edge, and what is in it starts below the bar.
 */
const fileUnderBar = (
	name: string,
	path: string,
	after?: (page: Page) => Promise<void>
): Scene => ({
	act: async (page, { variant }) => {
		await openTrip(page, variant);
		await desktopWindow(page, SUMMER);
		await expectPage(page, PLAN);
		await openFile(page, variant, path);
		const problem = await page.evaluate((height) => {
			const column = document.querySelector('[data-slot="page-column"]');
			const area = document.querySelector<HTMLElement>(
				'[data-slot="file-scroll"]'
			);
			if (!(column && area)) {
				return "no page column or scroll area";
			}
			const { top } = column.getBoundingClientRect();
			if (area.getBoundingClientRect().top !== top) {
				return "the file does not reach the top edge";
			}
			const inner =
				area instanceof HTMLIFrameElement ? area.contentDocument?.body : area;
			const room = inner ? getComputedStyle(inner).paddingTop : "none";
			return room === `${height}px` ? null : `the room on top is ${room}`;
		}, BAR_HEIGHT);
		if (problem) {
			throw new Error(problem);
		}
		if (after) {
			await after(page);
			return;
		}
		await page.mouse.move(800, 600);
		await page.mouse.wheel(0, 160);
		await page.waitForTimeout(400);
	},
	fresh: true,
	name,
	only: "desktop",
});

const expectText = async (
	page: Page,
	what: string,
	read: () => Promise<string | null>,
	wanted: string
): Promise<void> => {
	const found = await read();
	if (found !== wanted) {
		throw new Error(`${what} is ${found}, not ${wanted}`);
	}
	await page.waitForTimeout(0);
};

/** Nothing between the bar and what should sit right under it. */
async function startsAtBar(target: Locator): Promise<void> {
	const bottom = (edge: Element) => edge.getBoundingClientRect().bottom;
	const header = target.page().locator('[data-slot="page-column"] > header');
	const top = (await target.boundingBox())?.y ?? Number.NaN;
	const gap = Math.round(top - (await header.evaluate(bottom)));
	if (!(Math.abs(gap) <= 1)) {
		throw new Error(`It starts ${gap} px from the bar`);
	}
}

const MEDIA_PLAN = {
	path: "Photos.md",
	text: "The harbour",
	workspace: "Trip",
};

/** The Trip folder open on a page with two pictures and a video. */
const media = (
	name: string,
	after: (page: Page, variant: Variant) => Promise<void>
): Scene => ({
	act: async (page, { variant }) => {
		await withFolders(page);
		await writeFolder(page, "Trip", [
			[
				"Photos.md",
				`The harbour on the first evening.

![First evening](Harbour.png)

![The same evening](Harbour.png)

![Crossing.webm](Crossing.webm)
`,
			],
		]);
		await writeSamples(page, "Trip");
		await openFolder(page, variant, "Trip");
		await expectPage(page, MEDIA_PLAN);
		await after(page, variant);
	},
	fresh: true,
	name,
});

/** Clicks the page's first picture and gives the view that opens. */
async function openLightbox(page: Page): Promise<Locator> {
	await page.getByRole("button", { name: "Enlarge First evening" }).click();
	const box = page.locator('[data-slot="lightbox"]');
	await box.locator('img[alt="First evening"]').waitFor();
	await page.waitForTimeout(300);
	return box;
}

/** The page's video, in view and with its length known. */
async function showPlayer(page: Page): Promise<Locator> {
	const player = page.locator('[data-slot="video-player"]');
	await player.scrollIntoViewIfNeeded();
	await page.waitForFunction(() => {
		const video = document.querySelector("video");
		return Boolean(
			video && Number.isFinite(video.duration) && video.currentTime === 0
		);
	});
	return player;
}

const FILE_SCENES: Scene[] = [
	{
		act: async (page, { variant }) => {
			await openTrip(page, variant);
			if (variant.mobile) {
				await page.getByRole("button", { name: "Open pages" }).click();
			}
			await sidebar(page, variant)
				.getByRole("button", { exact: true, name: "Budget.xlsx" })
				.waitFor();
		},
		fresh: true,
		name: "files-sidebar",
	},
	{
		// From the page: a link, a `[[name]]` and a file block; then back.
		act: async (page, { variant }) => {
			await openTrip(page, variant);
			const body = page.getByLabel("Page content");
			await body.getByRole("link", { name: "guide" }).click();
			await page.locator(READY).locator(".page canvas").first().waitFor();
			await page.goBack();
			await expectPage(page, PLAN);
			await body.getByText("Budget.xlsx").click();
			await page.locator(READY).getByText("Lighthouse tickets").waitFor();
			await page.goBack();
			await expectPage(page, PLAN);
			await body.getByRole("button", { name: "Walking weekend.docx" }).click();
			await page.locator(READY).waitFor();
			await page.reload();
			await page.locator(READY).waitFor();
			await page.goBack();
			await expectPage(page, PLAN);
			await page.locator('img[alt="Harbour"]').waitFor();
		},
		fresh: true,
		name: "files-in-page",
	},
	media("page-lightbox", async (page) => {
		const box = await openLightbox(page);
		await box.getByText("1 of 2").waitFor();
		await page.keyboard.press("ArrowRight");
		await box.getByText("2 of 2").waitFor();
		await box.locator('img[alt="The same evening"]').waitFor();
		await page.waitForTimeout(400);
	}),
	media("page-lightbox-zoom", async (page) => {
		const box = await openLightbox(page);
		await page.keyboard.press("+");
		await page.keyboard.press("+");
		await page.waitForTimeout(400);
		const wider = await box
			.locator('[data-slot="lightbox-area"]')
			.evaluate((area) => area.scrollWidth > area.clientWidth);
		if (!wider) {
			throw new Error("The picture did not grow past the window");
		}
	}),
	media("page-lightbox-closed", async (page) => {
		const box = await openLightbox(page);
		await page.keyboard.press("Escape");
		await box.waitFor({ state: "detached" });
		await openLightbox(page);
		await page.mouse.click(8, 300);
		await box.waitFor({ state: "detached" });
		await expectPage(page, MEDIA_PLAN);
	}),
	media("page-video", async (page) => {
		const player = await showPlayer(page);
		await player.getByText("0:00", { exact: false }).first().waitFor();
	}),
	media("page-video-playing", async (page) => {
		const player = await showPlayer(page);
		await player.getByRole("button", { exact: true, name: "Play" }).focus();
		await page.keyboard.press("Space");
		await page
			.locator('[data-slot="video-player"][data-state="playing"]')
			.waitFor();
		await page.keyboard.press("k");
		await page
			.locator('[data-slot="video-player"][data-state="paused"]')
			.waitFor();
		await page.keyboard.press("m");
		await player.getByRole("button", { name: "Sound on" }).waitFor();
		await player.getByRole("button", { name: "Speed" }).click();
		await player.getByText("1.25×").waitFor();
		await page.keyboard.press("Home");
		await page.keyboard.press("ArrowRight");
		// Two seconds long, so five seconds on is its end.
		const at = await player
			.locator("video")
			.evaluate((video: HTMLVideoElement) => video.currentTime);
		if (!(at > 1)) {
			throw new Error(`The arrow key went to ${at} s`);
		}
	}),
	{
		act: async (page, { variant }) => {
			await openTrip(page, variant);
			await page.keyboard.press("ControlOrMeta+k");
			await page.getByPlaceholder("Search pages or type a command").waitFor();
			await page.keyboard.type("coast");
			await page.getByRole("option", { name: "Coast guide.pdf" }).waitFor();
			await page.getByRole("option", { name: "Coast talk.pptx" }).waitFor();
		},
		fresh: true,
		name: "files-palette",
	},
	file("file-pdf", "Coast guide.pdf", async (page) => {
		await page.locator(".textLayer").getByText("Harbour walk").waitFor();
		await bar(page).getByText("of 3").waitFor();
	}),
	file("file-pdf-page", "Coast guide.pdf", async (page) => {
		const input = bar(page).getByRole("textbox");
		await input.fill("3");
		await input.press("Enter");
		await page.locator(".textLayer").getByText("Old town").waitFor();
		await bar(page).getByRole("button", { name: "Zoom in" }).click();
		await page.waitForTimeout(800);
		await expectText(page, "The page", () => input.inputValue(), "3");
	}),
	file("file-word", "Walking weekend.docx", async (page) => {
		await page
			.frameLocator("iframe")
			.getByText("Walking weekend")
			.first()
			.waitFor();
	}),
	file("file-excel", "Budget.xlsx", async (page) => {
		await page.getByText("Lighthouse tickets").waitFor();
	}),
	file("file-excel-rows", "Budget.xlsx", async (page) => {
		await page.getByRole("tab", { name: "Steps" }).click();
		// On a phone the first sheet is still there while the second one slides in.
		await page
			.locator('[data-slot="file-scroll"]')
			.filter({ has: page.getByRole("table", { name: "Steps" }) })
			.evaluate((element) => element.scrollTo(0, element.scrollHeight));
		await page.getByRole("rowheader", { name: "2001" }).waitFor();
	}),
	file("file-csv", "Packing list.csv", async (page) => {
		await page.getByRole("cell", { exact: true, name: "007" }).waitFor();
	}),
	file("file-slides", "Coast talk.pptx", async (page) => {
		await page
			.locator(READY)
			.getByText("A weekend on the coast")
			.first()
			.waitFor();
		await bar(page).getByText("of 3").waitFor();
	}),
	file("file-image", "Harbour.png"),
	file("file-video", "Crossing.webm"),
	file("file-audio", "Tide bell.wav"),
	file("file-text", "Read me.txt"),
	fileUnderBar("title-bar-pdf", "Coast guide.pdf"),
	fileUnderBar("title-bar-pdf-page", "Coast guide.pdf", async (page) => {
		const input = bar(page).getByRole("textbox");
		await input.fill("2");
		await input.press("Enter");
		await page.waitForTimeout(800);
		await startsAtBar(page.locator(".pdf-pages .page").nth(1));
	}),
	fileUnderBar("title-bar-word", "Walking weekend.docx"),
	fileUnderBar("title-bar-excel", "Budget.xlsx", async (page) => {
		await page.getByRole("tab", { name: "Steps" }).click();
		await page.mouse.move(800, 600);
		await page.mouse.wheel(0, 410);
		await page.waitForTimeout(400);
		await startsAtBar(page.getByRole("columnheader").first());
	}),
	fileUnderBar("title-bar-slides", "Coast talk.pptx"),
	fileUnderBar("title-bar-image", "Harbour.png"),
	fileUnderBar("title-bar-text", "Read me.txt"),
	file("file-other", "Old letter.doc", undefined, CARD),
	file("file-torn", "Torn.pdf", undefined, CARD),
];

/**
 * A rich page for the editor and Ask AI shots: a trip plan with a cover, a
 * callout, a table, to-dos and a picture, brought in as a zip through Import
 * Markdown the way a user brings notes over.
 */
const COAST_MD = [
	"---",
	"icon: 🌊",
	"cover: blue",
	"---",
	"Three days on the coast in May: the harbour, the cliff path and the old town. The trains are booked, the rest is below.",
	"",
	"> [!note] 💡 Before we go",
	"> Check the tide times the night before the cliff walk. The lower path closes at high water.",
	"",
	"## Plan",
	"",
	"| Day | Walk | Distance |",
	"| --- | --- | --- |",
	"| Friday | Harbour to the lighthouse | 6 km |",
	"| Saturday | Cliff path | 14 km |",
	"| Sunday | Old town and the market | 4 km |",
	"",
	"## To do",
	"",
	"- [x] Book the train, 08:12 out on Friday",
	"- [x] Room at the Harbour Inn, two nights",
	"- [ ] Table for Saturday dinner at the Slipway",
	"- [ ] Ferry tickets to the island",
	"",
	"## Packing",
	"",
	"- Boots and a dry pair of socks",
	"- Rain jacket",
	"- The tide table",
	"",
	"![[Harbour.png]]",
	"",
].join("\n");

async function importCoast(page: Page, variant: Variant): Promise<void> {
	const samples = await sampleFiles(page);
	await guideOpen(page);
	await openWorkspaceMenu(page, variant);
	await page.getByRole("menuitem", { name: "Import Markdown" }).click();
	await page.locator('input[type="file"][accept]').setInputFiles({
		buffer: zip({
			"Coast weekend.md": COAST_MD,
			"Harbour.png": Buffer.from(samples["Harbour.png"] as string, "base64"),
		}),
		mimeType: "application/zip",
		name: "Coast weekend.zip",
	});
	await page.getByRole("button", { name: "Open imported pages" }).click();
	await page
		.getByLabel("Page content")
		.getByText("Three days on the coast")
		.waitFor();
	await page
		.getByLabel("Page content")
		.locator("img")
		.first()
		.waitFor({ state: "attached" });
	// The empty foot of the sidebar: over the page the mouse brings up a block's drag handle.
	await page.mouse.move(120, 900);
	await page.waitForTimeout(600);
}

const COAST_SOURCE = /<source n="(\d+)" title="Coast weekend">/;
const WORDS = /\S+\s*/g;

/** Ask AI calls this origin in the shots, so the mock below answers it with no CORS step. */
const MOCK_AI = "/shots-ai/v1";
const ASK_QUESTION = "What is still left to book for the coast weekend?";
const ASK_ANSWER = [
	"Two things are still open:",
	"",
	"- A table for Saturday dinner at the Slipway [n]",
	"- Ferry tickets to the island [n]",
	"",
	"The 08:12 train on Friday and two nights at the Harbour Inn are already booked [n]. Check the tide times the night before the cliff walk: the lower path closes at high water [n].",
].join("\n");

/**
 * MOCKED answer: no provider, no key and no model run in the shots. The chat
 * model is set to an OpenAI-compatible one at this origin, and Playwright
 * answers its `/chat/completions` call with a short stream that cites the
 * Coast weekend page by the number the app gave it in the prompt. `answers`
 * are given in turn instead, one for each question.
 */
export async function mockChatModel(
	page: Page,
	answers: string[] = []
): Promise<void> {
	const next = [...answers];
	await page.route(`**${MOCK_AI}/chat/completions`, async (route) => {
		const body = route.request().postDataJSON() as {
			messages?: { content: string; role: string }[];
		};
		const system =
			body.messages?.find((message) => message.role === "system")?.content ??
			"";
		const n = COAST_SOURCE.exec(system)?.[1] ?? "1";
		const pieces = (next.shift() ?? ASK_ANSWER)
			.replaceAll("[n]", `[${n}]`)
			.match(WORDS);
		const stream = (pieces ?? [])
			.map(
				(piece) =>
					`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`
			)
			.join("");
		await route.fulfill({
			body: `${stream}data: [DONE]\n\n`,
			contentType: "text/event-stream",
			status: 200,
		});
	});
	await guideOpen(page);
	await page.evaluate((baseUrl) => {
		localStorage.setItem(
			"ground:chat-model",
			JSON.stringify({ apiKey: "", baseUrl, model: "mock", provider: "openai" })
		);
		localStorage.setItem("ground:chat-model-works", "1");
	}, new URL(MOCK_AI, page.url()).href);
	await page.reload();
}

/** Notion's names: `Title <32 hex id>`. */
const notionId = (n: number): string =>
	n.toString(16).padStart(2, "0").repeat(16);
const inLink = (path: string): string => path.replaceAll(" ", "%20");

/** A small Notion "Markdown & CSV" export: pages, subpages and a database. */
export const notionExport = (): Record<string, string> => {
	const roadmap = `Product roadmap ${notionId(1)}`;
	const board = `${roadmap}/Roadmap ${notionId(2)}`;
	const meetings = `Meeting notes ${notionId(3)}`;
	const handbook = `Team handbook ${notionId(4)}`;
	const rows: [string, string, string, string][] = [
		["Offline sync", "In progress", "Maya", "Q1"],
		["Shared workspaces", "Not started", "Leo", "Q2"],
		["Home screen widgets", "Done", "Ana", "Q1"],
		["Faster search", "In progress", "Sam", "Q1"],
	];
	const csv = `Name,Status,Owner,Quarter\n${rows.map((row) => row.join(",")).join("\n")}\n`;
	return {
		[`${roadmap}.md`]: `# Product roadmap\n\n<aside>\n🚀 What we plan to ship this quarter, and who owns it.\n</aside>\n\n[Roadmap](${inLink(`${board}.csv`)})\n\n[Launch checklist](${inLink(`${roadmap}/Launch checklist ${notionId(5)}.md`)})\n`,
		[`${roadmap}/Launch checklist ${notionId(5)}.md`]:
			"# Launch checklist\n\n- [x] Release notes\n- [ ] Press kit\n- [ ] Store screenshots\n",
		[`${board}.csv`]: csv,
		[`${board}_all.csv`]: csv,
		...Object.fromEntries(
			rows.map(([name, status, owner, quarter], index) => [
				`${board}/${name} ${notionId(20 + index)}.md`,
				`# ${name}\n\nStatus: ${status}\nOwner: ${owner}\nQuarter: ${quarter}\n`,
			])
		),
		[`${meetings}.md`]:
			"# Meeting notes\n\nOne page per meeting, newest first.\n",
		[`${meetings}/Weekly sync ${notionId(6)}.md`]:
			"# Weekly sync\n\n- Offline sync is in beta\n- Widgets shipped on Tuesday\n",
		[`${meetings}/Design review ${notionId(7)}.md`]:
			"# Design review\n\nThe new sidebar keeps the page at full contrast.\n",
		[`${handbook}.md`]: "# Team handbook\n\nHow we work, in one place.\n",
		[`${handbook}/Onboarding ${notionId(8)}.md`]:
			"# Onboarding\n\nYour first week, day by day.\n",
		[`${handbook}/How we write ${notionId(9)}.md`]:
			"# How we write\n\nShort sentences. Plain words.\n",
		[`Reading list ${notionId(10)}.md`]:
			"# Reading list\n\n- [ ] The Design of Everyday Things\n- [x] Shape Up\n",
		[`Trip to Lisbon ${notionId(11)}.md`]:
			"# Trip to Lisbon\n\nFour days in March. Tram 28 early, before the crowds.\n",
	};
};

/**
 * The Ask AI panel with an answer, in one of the sidebar styles. The answer is
 * MOCKED (see mockChatModel): no AI provider is called.
 */
const askAi =
	(style: "standard" | "inset" | "floating"): Scene["act"] =>
	async (page, { variant }) => {
		await mockChatModel(page);
		await importCoast(page, variant);
		await page.evaluate((value) => {
			localStorage.setItem("ground:sidebar-style", value);
			window.dispatchEvent(new Event("ground:sidebar-style"));
		}, style);
		await page.getByRole("button", { exact: true, name: "Ask AI" }).click();
		const question = page.getByRole("textbox", { name: "Question" });
		await question.fill(ASK_QUESTION);
		await question.press("Enter");
		const panel = variant.mobile
			? page.getByRole("dialog")
			: page.locator('[data-slot="ask-panel"]');
		await panel.getByText("Sources", { exact: true }).waitFor();
		await panel.getByRole("button", { name: "Send" }).waitFor();
		await page.mouse.move(120, 900);
		await page.waitForTimeout(400);
	};

/** The new landing page set (issue #41): shoot with SHOTS_DESKTOP=1600x1000. */
const LANDING_SCENES: Scene[] = [
	{ act: askAi("standard"), fresh: true, name: "ask-ai" },
	{
		act: async (page, { variant }) => {
			await guideOpen(page);
			await openWorkspaceMenu(page, variant);
			await page.getByRole("menuitem", { name: "Import from Notion" }).click();
			await page.locator('input[type="file"][accept=".zip"]').setInputFiles({
				buffer: zip(notionExport()),
				mimeType: "application/zip",
				name: "Notion export.zip",
			});
			await page.getByRole("button", { exact: true, name: "Import" }).waitFor();
			await page.getByText("Trip to Lisbon").waitFor();
			await page.waitForTimeout(300);
		},
		fresh: true,
		name: "notion-import",
	},
	file("file-view", "Coast guide.pdf", async (page) => {
		await page.locator(".textLayer").getByText("Harbour walk").waitFor();
		await bar(page).getByText("of 3").waitFor();
	}),
	{
		act: (page, { variant }) => importCoast(page, variant),
		fresh: true,
		name: "editor",
	},
];

export const SCENES: Scene[] = [
	...FILE_SCENES,
	...SIDEBAR_WORKSPACE_SCENES,
	...VIEW_SCENES,
	...LANDING_SCENES,
	...WORKSPACE_SCENES,
	...DATABASE_SCENES,
	...DATABASE_VIEW_SCENES,
	...DRAWER_SCENES,
	...FLOW_SCENES,
	...PICKER_SCENES,
	...PLUGIN_SCENES,
	...SLIDE_SCENES,
	{
		act: (page) => guideOpen(page),
		fresh: true,
		name: "getting-started",
	},
	{
		act: (page, { variant }) => writePages(page, variant),
		fresh: true,
		name: "page",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			if (variant.mobile) {
				await page.getByRole("button", { name: "Open pages" }).click();
				await page.getByRole("dialog").getByText("Top bar").waitFor();
				return;
			}
			await page.locator("aside").getByText("Top bar").hover();
		},
		fresh: true,
		name: "sidebar",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await openWorkspaceMenu(page, variant);
		},
		fresh: true,
		name: "workspace-menu",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await openWorkspaceMenu(page, variant);
			await page.getByRole("menuitem", { name: "Settings" }).click();
			// The phone sheet keeps a hidden copy of each section name.
			await page.locator(':text("General"):visible').first().waitFor();
		},
		fresh: true,
		name: "settings",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page.getByRole("button", { name: "Page actions" }).click();
			await page.getByRole("menuitem", { name: "Export" }).waitFor();
		},
		fresh: true,
		name: "page-menu",
	},
	{
		act: problemScreen,
		fresh: true,
		name: "problem",
		path: () => "/#test-problem",
	},
	{
		act: missingFiles,
		fresh: true,
		name: "missing-files",
	},
	{
		act: problemReport,
		fresh: true,
		name: "problem-report",
		path: () => "/#test-problem",
	},
	{ act: styled("inset"), fresh: true, name: "inset", only: "desktop" },
	{ act: styled("floating"), fresh: true, name: "floating", only: "desktop" },
	{
		act: askAi("inset"),
		fresh: true,
		name: "ask-ai-inset",
		only: "desktop",
	},
	{
		act: askAi("floating"),
		fresh: true,
		name: "ask-ai-floating",
		only: "desktop",
	},
	{
		act: titleBar("standard"),
		fresh: true,
		name: "title-bar",
		only: "desktop",
	},
	{
		act: titleBar("inset"),
		fresh: true,
		name: "title-bar-inset",
		only: "desktop",
	},
	{
		act: christmasBar,
		fresh: true,
		name: "title-bar-christmas",
		only: "desktop",
	},
	{
		act: seasonSettings,
		fresh: true,
		name: "settings-seasonal",
		only: "desktop",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page.keyboard.press("Control+Backslash");
			await page.getByRole("button", { name: "Show sidebar" }).waitFor();
			const card = page.locator('aside[data-state="hidden"]');
			await card.waitFor({ state: "hidden" });
			await page.mouse.move(2, 400);
			await card.waitFor();
			await page.waitForTimeout(400);
			if (!(await card.isVisible())) {
				throw new Error("The peek card closed under a resting pointer");
			}
		},
		fresh: true,
		name: "hidden-peek",
		only: "desktop",
	},
	{
		// The peek card resizes by its edge and stays open while dragging.
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page.keyboard.press("Control+Backslash");
			await page.getByRole("button", { name: "Show sidebar" }).waitFor();
			const card = page.locator('aside[data-state="hidden"]');
			await card.waitFor({ state: "hidden" });
			await page.mouse.move(2, 400);
			await card.waitFor();
			await page.waitForTimeout(250);
			const before = await card.boundingBox();
			if (!before) {
				throw new Error("The peek card did not open");
			}
			const edge = before.x + before.width - 3;
			await page.mouse.move(edge, 400);
			await page.mouse.down();
			await page.mouse.move(edge + 80, 400, { steps: 8 });
			await page.mouse.up();
			await page.waitForTimeout(250);
			const after = await card.boundingBox();
			if (!(after && Math.abs(after.width - before.width - 80) <= 1)) {
				throw new Error(
					`The peek card did not resize: ${before.width} to ${after?.width}`
				);
			}
		},
		fresh: true,
		name: "peek-resized",
		only: "desktop",
	},
	{
		act: (page, { variant }) => importBlocks(page, variant),
		fresh: true,
		name: "blocks",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			if (variant.mobile) {
				await page.getByRole("button", { name: "Open pages" }).click();
			}
			await sidebar(page, variant)
				.getByRole("button", { exact: true, name: "Search" })
				.click();
			await page.getByPlaceholder("Search pages or type a command").waitFor();
		},
		fresh: true,
		name: "search",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page
				.getByLabel("Page content")
				.getByText("The chrome stays")
				.click();
			await page.keyboard.press("End");
			await page.keyboard.press("Enter");
			await page.keyboard.type("/");
			await page.getByRole("option", { name: "Heading 1" }).waitFor();
		},
		fresh: true,
		name: "slash-menu",
	},
	{
		act: async (page) => {
			await page.locator("main").getByText("Try it").waitFor();
			await page.keyboard.press("Control+k");
			await page
				.getByPlaceholder("Search pages or type a command")
				.fill("Import Markdown");
			await page
				.getByRole("option", { exact: true, name: "Import Markdown" })
				.click();
			await page.getByText("Markdown files or a zip").first().waitFor();
		},
		fresh: true,
		name: "import",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page.getByRole("button", { name: "Page actions" }).click();
			await page.getByRole("menuitem", { name: "Export" }).click();
			await page.getByText("Include images and files").waitFor();
		},
		fresh: true,
		name: "export",
	},
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await openSettingsSection(page, variant, "AI");
		},
		fresh: true,
		name: "settings-ai",
	},
];

/** Scroll a docs heading to the top so the block under it is in the shot. */
async function scrollToHeading(page: Page, id: string): Promise<void> {
	await page
		.locator(`#${id}`)
		.evaluate((heading) => heading.scrollIntoView({ block: "start" }));
}

/** A docs page with its first picture of the app at the top of the screen. */
const docsPicture = (name: string, path: string, above: string): Scene => ({
	act: async (page) => {
		const first = page.locator(above).first();
		await first.evaluate((part) => part.scrollIntoView({ block: "start" }));
		await page.evaluate(() => window.scrollBy(0, -90));
		const shown = page.locator('img[src^="/shots/"]:visible').first();
		await shown.evaluate((image: HTMLImageElement) => image.decode());
	},
	fresh: true,
	name,
	path: () => path,
});

/** The docs site (apps/fumadocs). Every scene opens a public page, no seed. */
export const DOCS_SCENES: Scene[] = [
	{ fresh: true, name: "docs-home", path: () => "/docs" },
	{ fresh: true, name: "docs-format", path: () => "/docs/format" },
	docsPicture("docs-views", "/docs/database-views", '[role="tablist"]'),
	docsPicture("docs-editor", "/docs/editor", "#the-slash-menu"),
	docsPicture("docs-phone", "/docs/phone", "#write"),
	docsPicture("docs-plugins", "/docs/plugins", "#add-a-plugin"),
	{
		// An old link to a section that now has a page of its own.
		act: (page) => page.waitForURL("**/docs/ai-writing"),
		fresh: true,
		name: "docs-moved",
		path: () => "/docs/ask-ai#write-with-ai",
	},
	{
		fresh: true,
		name: "docs-plugin",
		path: () => "/docs/plugin-build",
	},
	{
		act: (page) => scrollToHeading(page, "front-matter"),
		fresh: true,
		name: "docs-table",
		path: () => "/docs/format",
	},
	{
		act: (page) => scrollToHeading(page, "folder-layout"),
		fresh: true,
		name: "docs-code",
		path: () => "/docs/format",
	},
	{
		act: async (page) => {
			await page.evaluate(() =>
				window.scrollTo(0, document.documentElement.scrollHeight)
			);
		},
		fresh: true,
		name: "docs-end",
		path: () => "/docs",
	},
	{
		act: async (page) => {
			await page.keyboard.press("Control+k");
			await page.getByRole("dialog").waitFor();
		},
		fresh: true,
		name: "docs-search",
		path: () => "/docs",
	},
	{
		act: async (page) => {
			await page.getByRole("button", { name: "Open Sidebar" }).click();
			await page.locator("#nd-sidebar-mobile").waitFor();
		},
		fresh: true,
		name: "docs-sidebar",
		only: "phone",
		path: () => "/docs",
	},
];
