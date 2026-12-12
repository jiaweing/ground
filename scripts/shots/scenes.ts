import type { Page } from "@playwright/test";

export interface Variant {
	height: number;
	mobile: boolean;
	name: string;
	scheme: "light" | "dark";
	width: number;
}

/** What the seed step created, so scenes can open the right page. */
export interface SeedResult {
	pages: Record<string, string>;
}

export interface Scene {
	act?: (
		page: Page,
		context: { seed?: SeedResult; variant: Variant }
	) => Promise<void>;
	/** Shoot a fresh browser with no workspace content. */
	fresh?: boolean;
	name: string;
	/** Shoot at one width only, for a screen the other width does not have. */
	only?: "desktop" | "phone";
	path?: (seed?: SeedResult) => string;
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

const TITLE = 'input[aria-label="Page title"]';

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
async function writePages(page: Page, variant: Variant): Promise<void> {
	await page
		.locator("main")
		.getByRole("button", { exact: true, name: "New page" })
		.click();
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

async function openWorkspaceMenu(page: Page, variant: Variant): Promise<void> {
	if (variant.mobile) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
	await sidebar(page, variant)
		.getByRole("button", { exact: true, name: "Ground" })
		.click();
	await page.getByRole("menuitem", { name: "Settings" }).waitFor();
}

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

export const SCENES: Scene[] = [
	{
		act: async (page) => {
			await page
				.locator("main")
				.getByRole("button", { name: "Import Markdown" })
				.waitFor();
		},
		fresh: true,
		name: "first-run",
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
	{ act: styled("inset"), fresh: true, name: "inset", only: "desktop" },
	{ act: styled("floating"), fresh: true, name: "floating", only: "desktop" },
	{
		act: async (page, { variant }) => {
			await writePages(page, variant);
			await page.keyboard.press("Control+Backslash");
			await page.getByRole("button", { name: "Show sidebar" }).waitFor();
			await page.mouse.move(2, 400);
			await page.locator('aside[data-state="hidden"]').waitFor();
			await page.waitForTimeout(250);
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
			await page.mouse.move(2, 400);
			const card = page.locator('aside[data-state="hidden"]');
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
];
