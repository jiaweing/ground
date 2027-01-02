import type { Locator, Page } from "@playwright/test";

/** What every scene of a database needs: its files, its page and its views. */

/** A new workspace opens on its Getting started page. */
export async function guideOpen(page: Page): Promise<void> {
	await page.getByLabel("Page content").getByText("Try it").waitFor();
}

/** A file of the workspace: its path, its text, or its bytes as base64. */
export type WorkspaceFile = [path: string, text: string, coding?: "base64"];

/**
 * Write files into the browser workspace (the origin private file system,
 * `Ground/`), the way an opened folder holds them.
 */
export async function writeFiles(
	page: Page,
	files: WorkspaceFile[]
): Promise<void> {
	await page.evaluate(async (list) => {
		const origin = await navigator.storage.getDirectory();
		const root = await origin.getDirectoryHandle("Ground", { create: true });
		for (const [path, text, coding] of list) {
			const parts = path.split("/");
			const name = parts.pop() as string;
			let dir = root;
			for (const part of parts) {
				// biome-ignore lint/performance/noAwaitInLoops: each folder holds the next
				dir = await dir.getDirectoryHandle(part, { create: true });
			}
			const file = await dir.getFileHandle(name, { create: true });
			const writable = await file.createWritable();
			await writable.write(
				coding === "base64"
					? Uint8Array.from(atob(text), (byte) => byte.charCodeAt(0))
					: text
			);
			await writable.close();
		}
	}, files);
}

/** The text of a file of the workspace, or null when there is none. */
export const readFile = (page: Page, path: string): Promise<string | null> =>
	page.evaluate(async (file) => {
		try {
			const parts = file.split("/");
			const name = parts.pop() as string;
			const origin = await navigator.storage.getDirectory();
			let dir = await origin.getDirectoryHandle("Ground");
			for (const part of parts) {
				// biome-ignore lint/performance/noAwaitInLoops: each folder holds the next
				dir = await dir.getDirectoryHandle(part);
			}
			const handle = await dir.getFileHandle(name);
			return await (await handle.getFile()).text();
		} catch {
			return null;
		}
	}, path);

/** The database part of the open page. */
export const dbArea = (page: Page) => page.locator("main article");

/** A view tab by its name. */
export const viewTab = (page: Page, name: string) =>
	dbArea(page)
		.locator("div.overflow-x-auto > button[type=button]")
		.filter({ hasText: new RegExp(`^${name}$`) });

/** The view tab marked as the open one. */
const activeView = (page: Page): Promise<string[]> =>
	dbArea(page)
		.locator('button[aria-current="page"]')
		.allTextContents()
		.then((names) => names.map((name) => name.trim()));

export async function expectView(page: Page, name: string): Promise<void> {
	// On phones the views slide, and their tabs with them.
	await page.waitForTimeout(500);
	const active = await activeView(page);
	if (!active.includes(name)) {
		throw new Error(`Expected the ${name} view, found ${active.join(", ")}`);
	}
	const inUrl = new URL(page.url()).searchParams.get("view");
	if (inUrl !== name.toLowerCase()) {
		throw new Error(`Expected ?view=${name.toLowerCase()}, found ${inUrl}`);
	}
	// On a phone the tabs scroll sideways: the open one must be in sight.
	const hidden = await dbArea(page)
		.locator('button[aria-current="page"][data-view-tab]')
		.first()
		.evaluate((tab) => {
			const box = tab.parentElement?.getBoundingClientRect();
			const rect = tab.getBoundingClientRect();
			return box
				? rect.left < box.left - 1 || rect.right > box.right + 1
				: true;
		});
	if (hidden) {
		throw new Error(`The ${name} tab is scrolled out of sight`);
	}
}

/**
 * Write a database and open one of its views. Views that scenes open have
 * their name in small letters as their id.
 */
export async function openDatabaseFiles(
	page: Page,
	title: string,
	files: WorkspaceFile[],
	view: string
): Promise<void> {
	await guideOpen(page);
	await writeFiles(page, files);
	const url = `/?page=${encodeURIComponent(`${title}.md`)}&view=${view}`;
	await page.goto(new URL(url, page.url()).href);
	await dbArea(page).getByRole("button", { name: "Add a view" }).waitFor();
	await expectView(page, `${view.charAt(0).toUpperCase()}${view.slice(1)}`);
	await page.mouse.move(2, 600);
}

interface Point {
	x: number;
	y: number;
}

/** A finger rests this long, in ms, before it holds something. */
const HOLD_MS = 500;
/** This far inside an edge, in px, a held row scrolls what is under it. */
const INSIDE = 12;
const MOST_MOVES = 80;

/** The part of the screen the page scrolls in. */
const sightOf = (
	page: Page
): Promise<{ bottom: number; left: number; right: number; top: number }> =>
	dbArea(page).evaluate((article) => {
		let box = article.parentElement;
		const scrolls = (item: Element) =>
			["auto", "scroll"].includes(getComputedStyle(item).overflowY);
		while (box && !scrolls(box)) {
			box = box.parentElement;
		}
		const rect = (box ?? document.documentElement).getBoundingClientRect();
		return {
			bottom: Math.min(rect.bottom, window.innerHeight),
			left: Math.max(rect.left, 0),
			right: Math.min(rect.right, window.innerWidth),
			top: Math.max(rect.top, 0),
		};
	});

interface Pointer {
	down: (at: Point) => Promise<void>;
	move: (at: Point) => Promise<void>;
	up: () => Promise<void>;
}

const mouse = (page: Page): Pointer => ({
	down: async ({ x, y }) => {
		await page.mouse.move(x, y);
		await page.mouse.down();
	},
	move: ({ x, y }) => page.mouse.move(x, y),
	up: () => page.mouse.up(),
});

async function finger(page: Page): Promise<Pointer> {
	const client = await page.context().newCDPSession(page);
	const send = async (
		type: "touchEnd" | "touchMove" | "touchStart",
		touchPoints: Point[]
	) => {
		await client.send("Input.dispatchTouchEvent", { touchPoints, type });
	};
	return {
		down: async (at) => {
			await send("touchStart", [at]);
			await page.waitForTimeout(HOLD_MS);
		},
		move: (at) => send("touchMove", [at]),
		up: () => send("touchEnd", []),
	};
}

/**
 * Drag from a point to a place, with a finger on a phone and the mouse on
 * desktop. The place is measured again after every move, because the page
 * scrolls while a row is held near an edge.
 */
export async function drag(
	page: Page,
	mobile: boolean,
	from: Point,
	to: () => Promise<Point>
): Promise<void> {
	const pointer = mobile ? await finger(page) : mouse(page);
	const sight = await sightOf(page);
	let at = from;
	await pointer.down(from);
	for (let moves = 0; moves < MOST_MOVES; moves += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each move follows the last
		const goal = await to();
		const next = {
			x: Math.max(sight.left + INSIDE, Math.min(sight.right - INSIDE, goal.x)),
			y: Math.max(sight.top + INSIDE, Math.min(sight.bottom - INSIDE, goal.y)),
		};
		const there = Math.hypot(goal.x - at.x, goal.y - at.y) < 1;
		if (there && moves > 2) {
			await page.waitForTimeout(100);
			await pointer.up();
			return;
		}
		// Half of the way each time, then the last bit at once.
		const far = Math.hypot(next.x - at.x, next.y - at.y) > 24;
		at = far ? { x: (at.x + next.x) / 2, y: (at.y + next.y) / 2 } : next;
		await pointer.move(at);
		await page.waitForTimeout(40);
	}
	await pointer.up();
	throw new Error("The place to drop on never came into sight");
}

/** The middle of an element, near its top when it is tall. */
export async function middleOf(target: Locator): Promise<Point> {
	const box = await target.boundingBox();
	if (!box) {
		throw new Error("Nothing to point at: it is not on the page");
	}
	return { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 60) };
}

/** Long enough for a change to be in its file. */
export const saved = (page: Page): Promise<void> => page.waitForTimeout(900);

/** How long a slow machine may take to write a change to its file. */
const WRITTEN_MS = 5000;

/** Fails unless the file of a row or a database comes to hold this text. */
export async function expectInFile(
	page: Page,
	path: string,
	text: string
): Promise<void> {
	const until = Date.now() + WRITTEN_MS;
	let found = await readFile(page, path);
	while (!found?.includes(text)) {
		if (Date.now() > until) {
			throw new Error(
				`${path} does not hold "${text}": ${found?.slice(0, 600)}`
			);
		}
		// biome-ignore lint/performance/noAwaitInLoops: waits until the app has written the file
		await page.waitForTimeout(200);
		found = await readFile(page, path);
	}
}

/** Fails unless the file leaves its place. */
export async function expectNoFile(page: Page, path: string): Promise<void> {
	const until = Date.now() + WRITTEN_MS;
	// biome-ignore lint/performance/noAwaitInLoops: waits until the app has moved the file
	while ((await readFile(page, path)) !== null) {
		if (Date.now() > until) {
			throw new Error(`${path} is still there`);
		}
		await page.waitForTimeout(200);
	}
}
