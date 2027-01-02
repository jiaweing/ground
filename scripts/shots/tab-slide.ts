import type { Page } from "@playwright/test";
import {
	dbArea,
	expectView,
	guideOpen,
	openDatabaseFiles,
	viewTab,
	type WorkspaceFile,
	writeFiles,
} from "./database";
import { flick, glide, type Point, say } from "./finger";
import { sampleFiles } from "./samples";
import type { Scene } from "./scenes";

/**
 * Tabs that slide on a phone (docs/design/app-ui.md, Touch): database views
 * and the sheets of a spreadsheet. A real finger moves them, and every step is
 * checked by where things are, not only by a picture.
 */

/** The slide and a little more. */
const SETTLE_MS = 500;
/** How far off a place may be, in px. */
const NEAR = 3;

const DB = "Chores";
const ROWS = 24;
const VIEWS = ["List", "Gallery", "Calendar", "Table", "Board"];

const files: WorkspaceFile[] = [
	[
		`${DB}.md`,
		`---\nid: choresdatabase\ndatabase: ${JSON.stringify({
			properties: [
				{ id: "title", name: "Chore", type: "title" },
				{
					id: "state",
					name: "State",
					options: [
						{ color: "gray", group: "todo", id: "open", name: "Open" },
						{ color: "green", group: "done", id: "done", name: "Done" },
					],
					type: "status",
				},
				{ id: "day", name: "Day", type: "date" },
			],
			views: VIEWS.map((name) => ({
				dateProperty: name === "Calendar" ? "day" : undefined,
				groupBy: name === "Board" ? "state" : undefined,
				id: name.toLowerCase(),
				name,
				type: name.toLowerCase(),
			})),
		})}\n---\n`,
	],
	...Array.from({ length: ROWS }, (_, index): WorkspaceFile => {
		const number = String(index + 1).padStart(2, "0");
		return [
			`${DB}/Chore ${number}.md`,
			`---\nState: ${index % 3 === 0 ? "Done" : "Open"}\nDay: 2027-01-${number}\n---\n`,
		];
	}),
];

interface Slide {
	/** Inline styles a slide must not leave behind. */
	left: string[];
	mark: { height: number; left: number; seen: boolean; width: number };
	/** Running animations of the content. */
	moving: number;
	/** The open tab's place in the bar. */
	open: { left: number; name: string; width: number };
	panes: string[];
	/** Panes beside the open one that a reader or a key could still reach. */
	reachable: number;
	sliding: boolean;
	tabs: { left: number; name: string; width: number }[];
	width: number;
	/** How far the content is moved. */
	x: number;
}

const slideNow = (page: Page): Promise<Slide> =>
	page.evaluate(() => {
		const mark = document.querySelector<HTMLElement>("[data-tab] ~ [data-fit]");
		const bar = mark?.parentElement;
		const panes = [...document.querySelectorAll<HTMLElement>("[data-pane]")];
		const track = panes[0]?.parentElement;
		const frame = track?.parentElement;
		if (!(mark && bar && track && frame)) {
			throw new Error("The page has no tabs that slide");
		}
		const place = (el: Element) => {
			const { left, width } = el.getBoundingClientRect();
			return { left, name: el.textContent?.trim() ?? "", width };
		};
		const isOpen = (el: Element) =>
			el.getAttribute("aria-current") === "page" ||
			el.getAttribute("aria-selected") === "true";
		const tabs = [...bar.querySelectorAll("[data-tab]")];
		const open = tabs.find(isOpen);
		if (!open) {
			throw new Error("No tab is open");
		}
		return {
			left: [frame, track, mark, ...panes]
				.map((el) => el.getAttribute("style") ?? "")
				.filter(Boolean),
			mark: {
				...place(mark),
				height: mark.getBoundingClientRect().height,
				seen: getComputedStyle(mark).visibility === "visible",
			},
			moving: track.getAnimations().length,
			open: place(open),
			panes: panes.map((pane) => pane.dataset.pane ?? ""),
			reachable: panes.filter(
				({ dataset, inert }) =>
					dataset.pane !== open.getAttribute("data-tab") && !inert
			).length,
			sliding: "sliding" in bar.dataset,
			tabs: tabs.map(place),
			width: frame.clientWidth,
			x: new DOMMatrix(getComputedStyle(track).transform).e,
		};
	});

const check = (what: string, good: boolean, now: unknown): void => {
	if (!good) {
		throw new Error(`${what}: ${JSON.stringify(now)}`);
	}
	say(`slide: ${what}`);
};

/** Nothing of a slide is left on the page. */
async function expectRest(page: Page, what: string): Promise<void> {
	await page.waitForTimeout(SETTLE_MS);
	const now = await slideNow(page);
	check(
		`${what}, at rest`,
		now.panes.length === 1 &&
			now.left.length === 0 &&
			now.moving === 0 &&
			now.x === 0 &&
			!(now.sliding || now.mark.seen),
		now
	);
}

/** A finger that stays down between its moves. */
async function press(page: Page, from: Point) {
	const client = await page.context().newCDPSession(page);
	const send = (
		type: "touchEnd" | "touchMove" | "touchStart",
		touchPoints: Point[]
	) => client.send("Input.dispatchTouchEvent", { touchPoints, type });
	let at = from;
	await send("touchStart", [from]);
	return {
		lift: async () => {
			await send("touchEnd", []);
			await client.detach();
		},
		to: async (to: Point, steps = 20) => {
			const start = at;
			for (let step = 1; step <= steps; step += 1) {
				at = {
					x: start.x + ((to.x - start.x) * step) / steps,
					y: start.y + ((to.y - start.y) * step) / steps,
				};
				// biome-ignore lint/performance/noAwaitInLoops: a finger moves step by step
				await send("touchMove", [at]);
				await page.waitForTimeout(16);
			}
			await page.waitForTimeout(150);
		},
	};
}

/** The content and the mark are both on their way from one tab to the other. */
function expectBetween(now: Slide, from: string, to: string): void {
	const a = now.tabs.find(({ name }) => name === from);
	const b = now.tabs.find(({ name }) => name === to);
	const share = Math.abs(now.x) / now.width;
	if (!(a && b)) {
		throw new Error(`No tab ${from} or ${to}: ${JSON.stringify(now.tabs)}`);
	}
	check(
		`halfway from ${from} to ${to}: ${Math.round(share * 100)}%`,
		now.sliding &&
			now.mark.seen &&
			share > 0.3 &&
			share < 0.7 &&
			now.panes.length === 2 &&
			now.reachable === 0 &&
			Math.abs(now.mark.left - (a.left + (b.left - a.left) * share)) < NEAR &&
			Math.abs(now.mark.width - (a.width + (b.width - a.width) * share)) < NEAR,
		now
	);
}

/** At an end the content gives way a little and the mark is pressed thinner. */
async function expectEnd(
	page: Page,
	from: Point,
	across: number,
	shot?: () => Promise<void> | undefined
): Promise<void> {
	const before = await slideNow(page);
	const finger = await press(page, from);
	await finger.to({ x: from.x + across, y: from.y });
	const now = await slideNow(page);
	check(
		`${before.open.name} gives way ${Math.round(now.x)}px to a finger of ${across}px`,
		Math.sign(now.x) === Math.sign(across) &&
			Math.abs(now.x) > 20 &&
			Math.abs(now.x) < Math.abs(across) / 2 &&
			now.panes.length === 1 &&
			now.mark.width < before.open.width - 2,
		now
	);
	await shot?.();
	await finger.lift();
	await expectRest(page, `${before.open.name} after its end`);
	const after = await slideNow(page);
	check(
		`${after.open.name} stays open at its end`,
		after.open.name === before.open.name,
		after
	);
}

const scrollTop = (page: Page, to?: number): Promise<number> =>
	page.locator('[data-slot="page-scroll"]').evaluate((box, top) => {
		if (top !== undefined) {
			box.scrollTo({ behavior: "instant", top });
		}
		return box.scrollTop;
	}, to);

const AT: Point = { x: 290, y: 560 };
const LEFT: Point = { x: 100, y: 560 };

const views: Scene["act"] = async (page, { shot }) => {
	await openDatabaseFiles(page, DB, files, "list");
	await expectRest(page, "the list opens");
	await shot?.("rest");

	// A slow drag, stopped halfway, then let go too early.
	let finger = await press(page, AT);
	await finger.to({ ...AT, x: AT.x - 180 });
	let now = await slideNow(page);
	expectBetween(now, "List", "Gallery");
	check("the next view shows its rows", await shows(page, "gallery"), now);
	await shot?.("halfway");
	await finger.to({ ...AT, x: AT.x - 90 });
	await finger.lift();
	await expectRest(page, "a short drag springs back");
	await expectView(page, "List");

	await expectEnd(page, LEFT, 200, () => shot?.("start"));

	// A slow drag past the middle turns, and so does a flick.
	finger = await press(page, AT);
	await finger.to({ ...AT, x: AT.x - 240 });
	await finger.lift();
	now = await slideNow(page);
	check("let go past the middle it slides on", now.moving > 0, now);
	await expectRest(page, "the gallery");
	await expectView(page, "Gallery");
	await flick(page, LEFT, { across: 160 });
	await expectRest(page, "a flick back");
	await expectView(page, "List");

	// A tap across two tabs slides once, straight there.
	await viewTab(page, "Table").tap();
	now = await slideNow(page);
	check(
		"a tap slides",
		now.moving > 0 && now.sliding && now.panes.join() === "list,table",
		now
	);
	await expectRest(page, "the table after a tap");
	await expectView(page, "Table");

	// The table keeps the finger while it has more columns on that side.
	const grid = page.locator('[data-pane] [data-slot="data-grid"]').first();
	const box = await grid.boundingBox();
	const row = { x: 290, y: (box?.y ?? 300) + 120 };
	const columns = () =>
		grid.evaluate((el) => ({
			at: el.scrollLeft,
			more: el.scrollWidth - el.clientWidth,
		}));
	await glide(page, row, { ...row, x: 120 }, { ms: 300, rest: 120 });
	await expectRest(page, "a table scrolled to the side");
	const moved = await columns();
	check("the columns scroll first", moved.at > 40, moved);
	await expectView(page, "Table");
	await grid.evaluate((el) => el.scrollTo(el.scrollWidth, 0));
	await page.waitForTimeout(200);
	finger = await press(page, row);
	await finger.to({ ...row, x: row.x - 180 });
	expectBetween(await slideNow(page), "Table", "Board");
	await shot?.("table-end");
	await finger.to({ ...row, x: row.x - 260 });
	await finger.lift();
	await expectRest(page, "past the last column");
	await expectView(page, "Board");
	await board(page, shot);

	// From the middle of a long list the next view starts on top.
	await viewTab(page, "List").tap();
	await expectRest(page, "back to the list");
	await scrollTop(page, 0);
	const before = await scrollTop(page);
	await glide(
		page,
		AT,
		{ x: AT.x - 20, y: AT.y - 300 },
		{ ms: 300, rest: 150 }
	);
	await page.waitForTimeout(300);
	const down = await scrollTop(page);
	check("a finger still scrolls the page", down > before + 150, down);
	await expectView(page, "List");
	await scrollTop(page, 10_000);
	// The list ends above AT then; below it is the page's own text.
	await flick(page, { x: AT.x, y: 300 }, { across: -160 });
	await expectRest(page, "from a scrolled list");
	await expectView(page, "Gallery");
	const tops = await page.evaluate(() => {
		const top = (el?: Element | null) => el?.getBoundingClientRect().top ?? -1;
		return {
			bar: top(document.querySelector("[data-tab]")),
			page: top(document.querySelector('[data-slot="page-scroll"]')),
			pane: top(document.querySelector("[data-pane]")),
		};
	});
	check(
		"the next view starts on top under its tabs",
		tops.bar >= tops.page - 1 && tops.pane > tops.bar && tops.pane < 300,
		tops
	);
	await shot?.("from-scrolled");

	// Someone who asked for less motion gets the next view at once.
	await page.emulateMedia({ reducedMotion: "reduce" });
	await viewTab(page, "List").tap();
	now = await slideNow(page);
	check(
		"less motion: no slide",
		now.moving === 0 && !now.sliding && now.panes.length === 1,
		now
	);
	await flick(page, AT, { across: -160 });
	now = await slideNow(page);
	check("less motion: a flick turns at once", now.moving === 0, now);
	await expectView(page, "Gallery");
	await page.emulateMedia({ reducedMotion: null });
	await scrollTop(page, 0);
};

/** Whether the pane of a view has rows in it. */
const shows = (page: Page, id: string): Promise<boolean> =>
	page.locator(`[data-pane="${id}"]`).getByText("Chore 01").first().isVisible();

/** The last view: it gives way at its end, and a held card moves, not the view. */
async function board(
	page: Page,
	shot?: (name: string) => Promise<void>
): Promise<void> {
	const lists = page.locator('[data-pane="board"] .snap-x');
	const card = lists.locator("[data-drag-row]").first();
	const box = await card.boundingBox();
	const at = { x: (box?.x ?? 40) + 90, y: (box?.y ?? 400) + 20 };
	const finger = await press(page, at);
	await page.waitForTimeout(600);
	await finger.to({ x: at.x + 60, y: at.y + 10 });
	const now = await slideNow(page);
	const held = await page.locator("[data-dragging]").count();
	check("a held card moves alone", held > 0 && now.x === 0, { held, now });
	await finger.to(at);
	await finger.lift();
	await expectRest(page, "the card is back");
	await lists.evaluate((el) =>
		el.scrollTo({ behavior: "instant", left: el.scrollWidth })
	);
	await page.waitForTimeout(300);
	await expectEnd(page, AT, -200, () => shot?.("end"));
}

/** Sheets have their tabs below and scroll both ways by themselves. */
const sheets: Scene["act"] = async (page, { shot }) => {
	const book = (await sampleFiles(page))["Budget.xlsx"];
	if (!book) {
		throw new Error("The sample files have no Budget.xlsx");
	}
	await guideOpen(page);
	await writeFiles(page, [["Budget.xlsx", book, "base64"]]);
	await page.reload();
	await guideOpen(page);
	await page.getByRole("button", { name: "Open pages" }).tap();
	await page
		.getByRole("dialog")
		.getByRole("button", { exact: true, name: "Budget.xlsx" })
		.tap();
	const grid = page.locator('[data-slot="file-scroll"]').first();
	await grid.waitFor();
	await page.waitForTimeout(600);
	const open = async () => (await slideNow(page)).open.name;
	const expectSheet = async (name: string) => {
		const shown = await open();
		check(`the sheet is ${name}`, shown === name, shown);
	};
	await expectSheet("Costs");
	await shot?.("rest");
	const more = await grid.evaluate((box) => box.scrollWidth - box.clientWidth);
	say(`first sheet: ${more}px wider than the screen`);
	if (more > 1) {
		// With columns left on that side a flick scrolls them and the sheet stays.
		await flick(page, { x: 290, y: 400 }, { across: -160 });
		await expectRest(page, "a sheet scrolled to the side");
		await expectSheet("Costs");
		await grid.evaluate((box) => box.scrollTo(box.scrollWidth, 0));
		await page.waitForTimeout(200);
	}
	const finger = await press(page, { x: 290, y: 400 });
	await finger.to({ x: 110, y: 400 });
	expectBetween(await slideNow(page), "Costs", "Steps");
	await shot?.("halfway");
	await finger.to({ x: 210, y: 400 });
	await finger.lift();
	await expectRest(page, "a short drag springs back");
	await expectSheet("Costs");
	await grid.evaluate((box) => box.scrollTo(box.scrollWidth, 0));
	await page.waitForTimeout(200);
	await flick(page, { x: 290, y: 400 }, { across: -160 });
	await expectRest(page, "a flick");
	await expectSheet("Steps");
	await shot?.("next");
	await flick(page, { x: 100, y: 400 }, { across: 160 });
	await expectRest(page, "a flick back");
	await expectSheet("Costs");
	await expectEnd(page, { x: 100, y: 400 }, 200);
	const names = (await slideNow(page)).tabs.map(({ name }) => name);
	await page.getByRole("tab", { exact: true, name: names.at(-1) }).tap();
	const now = await slideNow(page);
	check("a tap slides", now.moving > 0 && now.panes.length === 2, now);
	await expectRest(page, "the last sheet");
	await expectSheet(names.at(-1) ?? "");
	await page.locator('[data-slot="file-scroll"]').evaluateAll((all) => {
		for (const box of all) {
			box.scrollTo(box.scrollWidth, 0);
		}
	});
	await page.waitForTimeout(200);
	await expectEnd(page, { x: 290, y: 400 }, -200);
};

/** On a wide screen a tab opens at once, as it always did. */
const wide: Scene["act"] = async (page) => {
	await openDatabaseFiles(page, DB, files, "list");
	await expectRest(page, "the list opens");
	await viewTab(page, "Board").click();
	const now = await slideNow(page);
	check(
		"wide: no slide",
		now.moving === 0 && !now.sliding && now.panes.length === 1,
		now
	);
	await expectRest(page, "wide, the board");
	await expectView(page, "Board");
	await dbArea(page).getByText("Chore 01").first().waitFor();
};

export const SLIDE_SCENES: Scene[] = [
	{ act: views, fresh: true, name: "slide-views", only: "phone" },
	{ act: sheets, fresh: true, name: "slide-sheets", only: "phone" },
	{ act: wide, fresh: true, name: "slide-wide", only: "desktop" },
];
