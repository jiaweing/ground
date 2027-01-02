import type { Locator, Page } from "@playwright/test";
import {
	dbArea,
	expectView,
	guideOpen,
	openDatabaseFiles,
	type WorkspaceFile,
	writeFiles,
} from "./database";
import { sampleFiles } from "./samples";
import type { Scene } from "./scenes";

/**
 * The phone drawer and the touch gestures, driven with a real finger: touches
 * go in through the browser's own input, at a pace of their own, and the page
 * says how fast they came. Every scene prints what it measured.
 */

interface Point {
	x: number;
	y: number;
}

const FRAME_MS = 16;
/** The drawer's slide and a little more. */
const SETTLE_MS = 450;
/** From this speed on, in px per ms, a finger counts as flicking. */
const FLICK = 0.4;

const say = (text: string): void => {
	process.stdout.write(`measure ${text}\n`);
};

const pause = (ms: number): Promise<void> =>
	new Promise((done) => {
		setTimeout(done, Math.max(0, ms));
	});

/**
 * Moves a finger from one point to another in `ms`, rests it for `rest` ms and
 * lifts it. The moves go out on time, whatever the page is busy with. Returns
 * the speed the page saw, in px per ms.
 */
async function glide(
	page: Page,
	from: Point,
	to: Point,
	{ ms, rest = 0 }: { ms: number; rest?: number }
): Promise<number> {
	await page.evaluate(() => {
		const seen: [time: number, x: number, y: number][] = [];
		Object.assign(window, { shotsFinger: seen });
		const note = (event: TouchEvent) => {
			const { 0: touch } = event.changedTouches;
			if (touch) {
				seen.push([event.timeStamp, touch.clientX, touch.clientY]);
			}
		};
		const options = { capture: true, passive: true };
		window.addEventListener("touchstart", note, options);
		window.addEventListener("touchmove", note, options);
		window.addEventListener(
			"touchend",
			() => {
				window.removeEventListener("touchstart", note, options);
				window.removeEventListener("touchmove", note, options);
			},
			{ capture: true, once: true }
		);
	});
	const client = await page.context().newCDPSession(page);
	const sent: Promise<unknown>[] = [];
	const send = (
		type: "touchEnd" | "touchMove" | "touchStart",
		touchPoints: Point[]
	) => {
		sent.push(client.send("Input.dispatchTouchEvent", { touchPoints, type }));
	};
	const steps = Math.max(2, Math.round(ms / FRAME_MS));
	const began = performance.now();
	send("touchStart", [from]);
	for (let step = 1; step <= steps; step += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each move has its own time
		await pause(began + (step * ms) / steps - performance.now());
		send("touchMove", [
			{
				x: from.x + ((to.x - from.x) * step) / steps,
				y: from.y + ((to.y - from.y) * step) / steps,
			},
		]);
	}
	await pause(rest);
	send("touchEnd", []);
	await Promise.all(sent);
	await client.detach();
	const seen = await page.evaluate(
		() =>
			(window as unknown as { shotsFinger: [number, number, number][] })
				.shotsFinger
	);
	const [first] = seen;
	const last = seen.at(-1);
	if (!(first && last) || last[0] <= first[0]) {
		throw new Error("The page saw no finger move");
	}
	return (
		Math.hypot(last[1] - first[1], last[2] - first[2]) / (last[0] - first[0])
	);
}

/** A finger that takes its time and rests before it lifts: no flick. */
const pull = (page: Page, from: Point, by: number): Promise<number> =>
	glide(page, from, { x: from.x, y: from.y + by }, { ms: 600, rest: 160 });

/** A quick flick, up or down by `by` or sideways by `across`. */
async function flick(
	page: Page,
	from: Point,
	{ across = 0, by = 0 }: { across?: number; by?: number }
): Promise<number> {
	const speed = await glide(
		page,
		from,
		{ x: from.x + across, y: from.y + by },
		{ ms: 110 }
	);
	if (speed < FLICK) {
		throw new Error(`The finger was too slow for a flick: ${speed.toFixed(2)}`);
	}
	return speed;
}

interface Drawer {
	bottom: number;
	full: number;
	half: number;
	handle: boolean;
	height: number;
	screen: number;
	/** How far its list is scrolled. */
	scroll: number;
	top: number;
}

/** The drawer on top, null when none is open. Marks its list for `scrollTo`. */
const drawerNow = (page: Page): Promise<Drawer | null> =>
	page.evaluate(() => {
		const panel = [
			...document.querySelectorAll<HTMLElement>('[data-phone-drawer~="panel"]'),
		]
			.filter((each) => each.getClientRects().length > 0)
			.at(-1);
		if (!panel) {
			return null;
		}
		const scrolls = (item: HTMLElement) =>
			item.scrollHeight > item.clientHeight + 1 &&
			["auto", "scroll"].includes(getComputedStyle(item).overflowY);
		const inner = [...panel.querySelectorAll<HTMLElement>("*")].find(
			(item) => item.clientHeight > 100 && scrolls(item)
		);
		const list = inner ?? panel;
		for (const old of document.querySelectorAll("[data-shots-list]")) {
			old.removeAttribute("data-shots-list");
		}
		list.setAttribute("data-shots-list", "");
		const rect = panel.getBoundingClientRect();
		const gap = 8;
		const handle = panel.querySelector<HTMLButtonElement>(
			'[data-phone-drawer="handle"]'
		);
		return {
			bottom: rect.bottom,
			full: Math.min(window.innerHeight * 0.94, window.innerHeight - 2 * gap),
			half: window.innerHeight / 2,
			handle: Boolean(handle && !handle.disabled),
			height: rect.height,
			screen: window.innerHeight,
			scroll: list.scrollTop,
			top: rect.top,
		};
	});

const scrollList = (page: Page, top: number): Promise<void> =>
	page
		.locator("[data-shots-list]")
		.evaluate((list, to) => list.scrollTo(0, to), top);

/** Waits out the slide, then fails unless the drawer has this size. */
async function expectSize(
	page: Page,
	what: string,
	size: "full" | "half"
): Promise<Drawer> {
	await page.waitForTimeout(SETTLE_MS);
	const drawer = await drawerNow(page);
	if (!drawer) {
		throw new Error(`${what}: no drawer is open`);
	}
	const share = Math.round((drawer.height / drawer.screen) * 100);
	say(
		`${what}: ${size}, ${Math.round(drawer.height)}px of ${drawer.screen} (${share}%), list at ${Math.round(drawer.scroll)}`
	);
	if (Math.abs(drawer.height - drawer[size]) > 2) {
		throw new Error(
			`${what}: ${Math.round(drawer.height)}px high, not ${Math.round(drawer[size])}`
		);
	}
	if (Math.abs(drawer.screen - drawer.bottom - 8) > 2) {
		throw new Error(`${what}: its bottom edge is at ${drawer.bottom}`);
	}
	return drawer;
}

async function expectClosed(page: Page, what: string, left = 0): Promise<void> {
	await page.waitForTimeout(SETTLE_MS + 200);
	const open = await page
		.locator('[data-phone-drawer~="panel"]')
		.filter({ visible: true })
		.count();
	say(`${what}: ${open} drawers open`);
	if (open !== left) {
		throw new Error(`${what}: ${open} drawers are open, not ${left}`);
	}
}

/** Fails unless a finger on the middle of this button would press it. */
async function expectPressable(what: string, button: Locator): Promise<void> {
	const found = await button.evaluate((element) => {
		const rect = element.getBoundingClientRect();
		const hit = document.elementFromPoint(
			rect.left + rect.width / 2,
			rect.top + rect.height / 2
		);
		return {
			bottom: rect.bottom,
			hit: element.contains(hit),
			screen: window.innerHeight,
		};
	});
	say(
		`${what}: button ends at ${Math.round(found.bottom)} of ${found.screen}, pressable ${found.hit}`
	);
	if (!found.hit || found.bottom > found.screen) {
		throw new Error(`${what}: the button at the bottom is out of reach`);
	}
}

const handleOf = (page: Page) =>
	page.locator('[data-phone-drawer="handle"]').filter({ visible: true }).last();

/** Ask AI shows once a model works. This one is never called. */
async function withModel(page: Page): Promise<void> {
	await guideOpen(page);
	await page.evaluate((baseUrl) => {
		localStorage.setItem(
			"ground:chat-model",
			JSON.stringify({ apiKey: "", baseUrl, model: "mock", provider: "openai" })
		);
		localStorage.setItem("ground:chat-model-works", "1");
	}, new URL("/mock-ai", page.url()).href);
	await page.reload();
}

const middleX = 195;
/** A point in the list of the drawer, so far under its top edge. */
const inList = (drawer: Drawer, under = 220): Point => ({
	x: middleX,
	y: drawer.top + under,
});
const onHandle = (drawer: Drawer): Point => ({
	x: middleX,
	y: drawer.top + 12,
});

const MANY = 40;

/** A workspace with more pages than a screen holds. */
async function manyPages(page: Page): Promise<void> {
	await guideOpen(page);
	await writeFiles(
		page,
		Array.from({ length: MANY }, (_, index): WorkspaceFile => {
			const name = `Note ${String(index + 1).padStart(2, "0")}`;
			return [`${name}.md`, `What is in ${name.toLowerCase()}.\n`];
		})
	);
	await page.reload();
	await guideOpen(page);
}

const openPages = async (page: Page): Promise<void> => {
	await page.getByRole("button", { name: "Open pages" }).tap();
	await page.getByRole("dialog").getByText("Note 01").waitFor();
};

const openSearch = async (page: Page): Promise<Locator> => {
	await page
		.getByRole("dialog")
		.getByRole("button", { exact: true, name: "Search" })
		.tap();
	const field = page.getByPlaceholder("Search pages or type a command");
	await field.waitFor();
	return field;
};

/** The whole life of a long drawer: half, full, scroll, half, closed. */
const longDrawer: Scene["act"] = async (page, { shot }) => {
	await manyPages(page);
	await openPages(page);
	let drawer = await expectSize(page, "opens", "half");
	await shot?.("half");

	let speed = await pull(page, inList(drawer), -260);
	say(`pull up at ${speed.toFixed(2)} px/ms`);
	drawer = await expectSize(page, "pulled up", "full");
	if (drawer.scroll !== 0) {
		throw new Error("The list scrolled while the drawer grew");
	}
	await shot?.("full");

	await pull(page, inList(drawer, 500), -300);
	drawer = await expectSize(page, "pulled up at full", "full");
	if (drawer.scroll < 100) {
		throw new Error(`The list did not scroll: ${drawer.scroll}`);
	}
	const before = drawer.scroll;
	await pull(page, inList(drawer, 300), 80);
	drawer = await expectSize(page, "pulled down in the middle", "full");
	if (drawer.scroll >= before) {
		throw new Error("The list did not scroll back");
	}

	await scrollList(page, 0);
	await pull(page, inList(drawer), 300);
	drawer = await expectSize(page, "pulled down at the top", "half");

	await scrollList(page, 300);
	await pull(page, inList(drawer, 260), -120);
	drawer = await expectSize(page, "mid-list at half", "half");
	if (drawer.scroll < 350) {
		throw new Error(`The list at half did not scroll: ${drawer.scroll}`);
	}
	await scrollList(page, 0);

	speed = await flick(page, inList(drawer), { by: -140 });
	say(`flick up at ${speed.toFixed(2)} px/ms`);
	drawer = await expectSize(page, "flicked up", "full");
	speed = await flick(page, inList(drawer), { by: 140 });
	say(`flick down at ${speed.toFixed(2)} px/ms`);
	drawer = await expectSize(page, "flicked down", "half");

	await handleOf(page).tap();
	drawer = await expectSize(page, "handle tapped", "full");
	await handleOf(page).tap();
	drawer = await expectSize(page, "handle tapped again", "half");

	await pull(page, onHandle(drawer), 60);
	drawer = await expectSize(page, "let go too early", "half");
	await pull(page, onHandle(drawer), 260);
	await expectClosed(page, "pulled down again");

	await openPages(page);
	drawer = await expectSize(page, "opened again", "half");
	speed = await flick(page, inList(drawer), { by: 140 });
	say(`flick closed at ${speed.toFixed(2)} px/ms`);
	await expectClosed(page, "flicked closed");

	await openPages(page);
	await handleOf(page).tap();
	await expectSize(page, "last look", "full");
};

/** The search palette: focus and typing, and a list that scrolls by itself. */
const searchDrawer: Scene["act"] = async (page, { shot }) => {
	await manyPages(page);
	await openPages(page);
	const field = await openSearch(page);
	let drawer = await expectSize(page, "search opens", "half");
	await shot?.("half");
	// The list goes to its first row by itself: the drawer stays.
	await scrollList(page, 200);
	await page.keyboard.press("Home");
	await expectSize(page, "first row", "half");
	await field.tap();
	drawer = await expectSize(page, "field tapped", "full");
	await page.keyboard.type("note 1", { delay: 40 });
	await expectSize(page, "typed", "full");
	await shot?.("typed");
	await field.fill("");
	await scrollList(page, 0);
	await pull(page, inList(drawer), 300);
	drawer = await expectSize(page, "search pulled down", "half");
	await page.keyboard.type("n");
	drawer = await expectSize(page, "typing brings it up", "full");
	if (drawer.scroll > 0) {
		throw new Error("The first results are out of sight");
	}
	// No runner has an on-screen keyboard. This sets what the app reads from one.
	await page.evaluate(() => {
		const root = document.documentElement.style;
		root.setProperty("--keyboard-inset", "336px");
		root.setProperty("--visual-height", `${window.innerHeight - 336}px`);
	});
	await page.waitForTimeout(SETTLE_MS);
	const above = await drawerNow(page);
	say(`over a keyboard of 336px: ${JSON.stringify(above)}`);
	if (!above || above.top < 0 || above.bottom > above.screen - 336) {
		throw new Error("The drawer does not fit above the keyboard");
	}
};

/** One letter with many pages to find: the first result is in sight. */
const searchTop: Scene["act"] = async (page) => {
	await manyPages(page);
	await openPages(page);
	await openSearch(page);
	await page.keyboard.type("n");
	await page.waitForTimeout(1200);
	const first = await page.getByRole("option").first().boundingBox();
	say(`one letter typed: first result at ${Math.round(first?.y ?? -1)}`);
};

/** A form with its field and buttons pinned at the bottom. */
const askDrawer: Scene["act"] = async (page, { shot }) => {
	await withModel(page);
	await guideOpen(page);
	await page.getByRole("button", { exact: true, name: "Ask AI" }).tap();
	const question = page.getByRole("textbox", { name: "Question" });
	const send = page.getByRole("button", { name: "Send" });
	await question.waitFor();
	let drawer = await expectSize(page, "Ask AI opens", "half");
	await expectPressable("footer at half", send);
	await shot?.("half");
	await question.tap();
	drawer = await expectSize(page, "question tapped", "full");
	await expectPressable("footer at full", send);
	await question.fill("What is on the list for Saturday?");
	await shot?.("full");
	await pull(page, onHandle(drawer), 300);
	await expectSize(page, "Ask AI pulled down", "half");
	await expectPressable("footer back at half", send);
	await question.tap();
	await expectSize(page, "question tapped again", "full");
	await page.evaluate(() => {
		const root = document.documentElement.style;
		root.setProperty("--keyboard-inset", "336px");
		root.setProperty("--visual-height", `${window.innerHeight - 336}px`);
	});
	await page.waitForTimeout(SETTLE_MS);
	const above = await drawerNow(page);
	say(`Ask AI over a keyboard of 336px: ${JSON.stringify(above)}`);
	if (!above || above.top < 0 || above.bottom > above.screen - 336) {
		throw new Error("The drawer does not fit above the keyboard");
	}
	await expectPressable("footer over the keyboard", send);
};

const DB = "Errands";

const errand = (title: string, state: string, day: number): WorkspaceFile => [
	`${DB}/${title}.md`,
	`---\nState: ${state}\nDay: 2027-01-${String(day).padStart(2, "0")}\n---\n`,
];

const DB_FILES: WorkspaceFile[] = [
	[
		`${DB}.md`,
		`---\nid: errandsdatabase\ndatabase: ${JSON.stringify({
			properties: [
				{ id: "title", name: "Errand", type: "title" },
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
			views: [
				{ id: "list", name: "List", type: "list" },
				{ id: "gallery", name: "Gallery", type: "gallery" },
				{
					dateProperty: "day",
					id: "calendar",
					name: "Calendar",
					type: "calendar",
				},
			],
		})}\n---\n`,
	],
	errand("Return the library books", "Open", 5),
	errand("Collect the parcel", "Done", 7),
	errand("Water the plants", "Open", 9),
	errand("Book the dentist", "Open", 12),
	errand("Fix the bike light", "Done", 14),
];

const openErrands = (page: Page, view: string): Promise<void> =>
	openDatabaseFiles(page, DB, DB_FILES, view);

/** A short menu keeps its own height and has no second size. */
const shortDrawer: Scene["act"] = async (page, { shot }) => {
	await openErrands(page, "list");
	const add = dbArea(page).getByRole("button", { name: "Add a view" });
	await add.tap();
	await page.waitForTimeout(SETTLE_MS);
	const own = await drawerNow(page);
	if (!own || own.height > own.half - 10 || own.handle) {
		throw new Error(`The short menu is wrong: ${JSON.stringify(own)}`);
	}
	say(`short menu: ${Math.round(own.height)}px, handle ${own.handle}`);
	await pull(page, inList(own, 120), -200);
	await page.waitForTimeout(SETTLE_MS);
	const after = await drawerNow(page);
	say(`short menu pulled up: ${Math.round(after?.height ?? 0)}px`);
	if (Math.abs((after?.height ?? 0) - own.height) > 1) {
		throw new Error("The short menu changed its height");
	}
	await shot?.("menu");
	await pull(page, inList(own, 60), own.height * 0.7);
	await expectClosed(page, "short menu pulled down");
	await add.tap();
	await page.waitForTimeout(SETTLE_MS);
};

const FILTERS = 7;

/** A drawer that scrolls as a whole, with its button pinned at the bottom. */
const footerDrawer: Scene["act"] = async (page, { shot }) => {
	await openErrands(page, "list");
	await dbArea(page).getByRole("button", { name: "Filter" }).tap();
	const add = page.getByRole("button", { name: "Add filter" });
	for (let index = 0; index < FILTERS; index += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each tap adds a row
		await add.tap();
	}
	await page.waitForTimeout(SETTLE_MS);
	await drawerNow(page);
	await scrollList(page, 0);
	let drawer = await expectSize(page, "filters", "half");
	await expectPressable("add filter at half", add);
	await shot?.("half");
	await pull(page, onHandle(drawer), -300);
	drawer = await expectSize(page, "filters pulled up", "full");
	await expectPressable("add filter at full", add);
	await shot?.("full");
	await handleOf(page).tap();
	await expectSize(page, "filters back", "half");
	await expectPressable("add filter back at half", add);
};

/** The height changes at once for someone who asked for less motion. */
const stillDrawer: Scene["act"] = async (page) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await manyPages(page);
	await openPages(page);
	await expectSize(page, "less motion opens", "half");
	const heights = await handleOf(page).evaluate(async (handle) => {
		const panel = handle.parentElement as HTMLElement;
		(handle as HTMLButtonElement).click();
		const first = panel.getBoundingClientRect().height;
		await new Promise((done) => setTimeout(done, 400));
		return [first, panel.getBoundingClientRect().height];
	});
	say(`less motion: ${heights.join(" then ")}`);
	if (heights[0] !== heights[1]) {
		throw new Error("The drawer slides although motion is reduced");
	}
};

/** Views and months, each beside its tabs and its buttons. */
const swipeViews: Scene["act"] = async (page, { shot }) => {
	await openErrands(page, "list");
	const box = await dbArea(page).getByText("Water the plants").boundingBox();
	const row = { x: middleX, y: (box?.y ?? 400) + 10 };
	let speed = await flick(page, { ...row, x: 290 }, { across: -160 });
	say(`swipe to the next view at ${speed.toFixed(2)} px/ms`);
	await expectView(page, "Gallery");
	await shot?.("gallery");
	speed = await flick(page, { ...row, x: 100 }, { across: 160 });
	say(`swipe back at ${speed.toFixed(2)} px/ms`);
	await expectView(page, "List");
	// At the first view there is nothing before it, and a slow drag is no swipe.
	await flick(page, { ...row, x: 100 }, { across: 160 });
	await expectView(page, "List");
	await glide(
		page,
		{ ...row, x: 290 },
		{ ...row, x: 120 },
		{ ms: 800, rest: 100 }
	);
	await expectView(page, "List");
	await dbArea(page)
		.locator("[data-view-tab]")
		.filter({ hasText: "Calendar" })
		.tap();
	await expectView(page, "Calendar");
	const month = dbArea(page).locator("[data-month]");
	const names = [await month.getAttribute("data-month")];
	const grid = { x: 290, y: 480 };
	await flick(page, grid, { across: -160 });
	await page.waitForTimeout(300);
	names.push(await month.getAttribute("data-month"));
	await shot?.("month");
	await flick(page, { ...grid, x: 100 }, { across: 160 });
	await page.waitForTimeout(300);
	names.push(await month.getAttribute("data-month"));
	say(`months: ${names.join(", ")}`);
	await expectView(page, "Calendar");
	if (names[0] === names[1] || names[0] !== names[2]) {
		throw new Error(`The months did not follow: ${names.join(", ")}`);
	}
};

/** The sheets of a spreadsheet, once one has no more columns to that side. */
const swipeSheets: Scene["act"] = async (page, { shot }) => {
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
	const grid = page.locator('[data-slot="file-scroll"]');
	await grid.waitFor();
	await page.waitForTimeout(600);
	const shown = () =>
		page.locator('[role="tab"][aria-selected="true"]').textContent();
	const names = [await shown()];
	const more = await grid.evaluate((box) => box.scrollWidth - box.clientWidth);
	if (more > 1) {
		// With columns left on that side a flick scrolls them and the sheet stays.
		await flick(page, { x: 290, y: 400 }, { across: -160 });
		await page.waitForTimeout(600);
		names.push(await shown());
		await grid.evaluate((box) => box.scrollTo(box.scrollWidth, 0));
		await page.waitForTimeout(200);
	}
	say(`first sheet: ${more}px wider than the screen, ${names.join(", ")}`);
	if (names.some((name) => name !== "Costs")) {
		throw new Error("The sheet changed before its columns ran out");
	}
	await flick(page, { x: 290, y: 400 }, { across: -160 });
	await page.waitForTimeout(500);
	const next = await shown();
	await shot?.("next");
	await flick(page, { x: 100, y: 400 }, { across: 160 });
	await page.waitForTimeout(500);
	const back = await shown();
	say(`sheets: ${next}, then ${back}`);
	if (next !== "Steps" || back !== "Costs") {
		throw new Error(`The sheets did not follow: ${next}, then ${back}`);
	}
};

/**
 * Rests a finger on `row` until its menu opens and lifts it there. The menu is
 * a drawer, so an item can lie right under the finger: lifting must not press it.
 * Returns that item's text, empty when the finger is beside the menu.
 */
async function hold(page: Page, row: Locator): Promise<string> {
	const box = await row.boundingBox();
	if (!box) {
		throw new Error("The row to hold is not shown");
	}
	const at = { x: box.x + 80, y: box.y + box.height / 2 };
	await page.evaluate(() => {
		const pressed: string[] = [];
		Object.assign(window, { shotsPressed: pressed });
		window.addEventListener(
			"click",
			({ target }) => {
				pressed.push(
					target instanceof Element ? (target.textContent ?? "") : ""
				);
			},
			{ capture: true }
		);
	});
	const client = await page.context().newCDPSession(page);
	await client.send("Input.dispatchTouchEvent", {
		touchPoints: [at],
		type: "touchStart",
	});
	await page.getByRole("menuitem").first().waitFor();
	await page.waitForTimeout(SETTLE_MS);
	const under = await page.evaluate(
		({ x, y }) =>
			document.elementFromPoint(x, y)?.closest('[role="menuitem"]')
				?.textContent ?? "",
		at
	);
	await client.send("Input.dispatchTouchEvent", {
		touchPoints: [],
		type: "touchEnd",
	});
	await client.detach();
	await page.waitForTimeout(SETTLE_MS);
	const pressed = await page.evaluate(
		() => (window as unknown as { shotsPressed: string[] }).shotsPressed
	);
	say(
		`held at ${Math.round(at.y)}, over "${under}", pressed by lifting: ${pressed.length}`
	);
	if (pressed.length > 0) {
		throw new Error(`Lifting the finger pressed "${pressed.join(", ")}"`);
	}
	return under;
}

/** Trash: a finger held on a row opens the menu a right-click opens. */
const holdTrash: Scene["act"] = async (page) => {
	await guideOpen(page);
	await writeFiles(page, [
		[".trash/Old packing list.md", "Two bags.\n"],
		[".trash/Draft letter.md", "Dear all,\n"],
	]);
	await page.reload();
	await guideOpen(page);
	await page.getByRole("button", { name: "Open pages" }).tap();
	const field = await openSearch(page);
	await field.fill("trash");
	await page.getByRole("option", { exact: true, name: "Trash" }).tap();
	const rows = page.locator('[role="dialog"] li');
	const row = rows.filter({ hasText: "Old packing list" });
	await row.waitFor();
	await page.waitForTimeout(SETTLE_MS);
	if (!(await hold(page, row))) {
		throw new Error("No item lies under the finger: this proves nothing");
	}
	await page.getByRole("menuitem", { name: "Delete forever" }).waitFor();
	await page.getByRole("menuitem", { name: "Restore" }).waitFor();
	for (const name of ["Old packing list", "Draft letter"]) {
		// biome-ignore lint/performance/noAwaitInLoops: two rows, one page
		await rows.filter({ hasText: name }).waitFor();
	}
	say("hold on a trashed page: menu with Restore and Delete forever");
};

/** A page low in the list: its menu opens under the finger and waits. */
const holdPage: Scene["act"] = async (page) => {
	await manyPages(page);
	await openPages(page);
	await page.waitForTimeout(SETTLE_MS);
	const row = page
		.locator('[role="dialog"] [data-tree-path]')
		.filter({ hasText: "Note 04" });
	if (!(await hold(page, row))) {
		throw new Error("No item lies under the finger: this proves nothing");
	}
	await page.getByRole("menuitem", { name: "Move to trash" }).waitFor();
	await row.waitFor();
};

/** The same parts on a wide screen: beside their trigger, without a handle. */
const wide: Scene["act"] = async (page, { shot }) => {
	const noHandle = async (what: string) => {
		await page.waitForTimeout(SETTLE_MS);
		const handles = await page
			.locator('[data-phone-drawer="handle"]')
			.filter({ visible: true })
			.count();
		say(`${what}: ${handles} handles shown`);
		if (handles > 0) {
			throw new Error(`${what} shows the phone handle`);
		}
		await shot?.(what);
	};
	await withModel(page);
	await openErrands(page, "list");
	const filter = dbArea(page).getByRole("button", { name: "Filter" });
	await filter.click();
	await page.getByRole("button", { name: "Add filter" }).click();
	await page.getByRole("button", { name: "Add filter" }).click();
	await noHandle("filter");
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Page actions" }).click();
	await page.getByRole("menuitem", { name: "Export" }).waitFor();
	await noHandle("menu");
	await page.getByRole("menuitem", { name: "Export" }).click();
	await page
		.getByRole("heading", { exact: true, name: "Export" })
		.last()
		.waitFor();
	await noHandle("dialog");
	await page.keyboard.press("Escape");
	await page.getByRole("button", { exact: true, name: "Ask AI" }).click();
	await page.getByRole("textbox", { name: "Question" }).waitFor();
	await noHandle("panel");
};

const phone = (name: string, act: Scene["act"]): Scene => ({
	act,
	fresh: true,
	name,
	only: "phone",
});

export const DRAWER_SCENES: Scene[] = [
	phone("drawer-long", longDrawer),
	phone("drawer-search", searchDrawer),
	phone("drawer-search-top", searchTop),
	phone("drawer-ask", askDrawer),
	phone("drawer-short", shortDrawer),
	phone("drawer-footer", footerDrawer),
	phone("drawer-still", stillDrawer),
	phone("swipe-views", swipeViews),
	phone("swipe-sheets", swipeSheets),
	phone("hold-trash", holdTrash),
	phone("hold-page", holdPage),
	{
		act: wide,
		fresh: true,
		name: "drawer-wide",
		only: "desktop",
		tablet: true,
	},
];
