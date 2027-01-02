import type { Locator, Page } from "@playwright/test";
import { expectInFile } from "./database";
import { type Scene, type Variant, writePages } from "./scenes";

/**
 * What the lists to choose from remember (#55): the command palette, "Move to"
 * and the icon picker. Each scene removes a row, brings it back and pins one.
 */

const SEARCH = "Search pages or type a command";
const SETTLE_MS = 400;

const group = (page: Page, name: string): Locator =>
	page.locator("[cmdk-group]").filter({
		has: page.locator("[cmdk-group-heading]").getByText(name, { exact: true }),
	});

const option = (root: Locator, name: string): Locator =>
	root.getByRole("option", { exact: true, name });

const note = (page: Page, text: string): Locator =>
	page.getByRole("status").getByText(text, { exact: true });

const isTyping = (page: Page): Promise<boolean> =>
	page.evaluate(() => document.activeElement instanceof HTMLInputElement);

const undo = (page: Page): Promise<void> =>
	page
		.getByRole("status")
		.getByRole("button", { exact: true, name: "Undo" })
		.click();

/** Presses a button at the end of a row, by finger or after pointing at it. */
const pressOn = async (
	page: Page,
	row: Locator,
	label: string,
	{ mobile }: Variant
): Promise<void> => {
	if (!mobile) {
		await row.hover();
		await row.getByLabel(label, { exact: true }).click();
		return;
	}
	const before = await isTyping(page);
	await row.getByLabel(label, { exact: true }).tap();
	await page.waitForTimeout(SETTLE_MS);
	if (!before && (await isTyping(page))) {
		throw new Error(`${label} opened the keyboard`);
	}
};

const openPalette = async (page: Page): Promise<void> => {
	await page.keyboard.press("ControlOrMeta+k");
	await page.getByPlaceholder(SEARCH).waitFor();
	await page.waitForTimeout(SETTLE_MS);
};

const search: Scene["act"] = async (page, { shot, variant }) => {
	await writePages(page, variant);
	await openPalette(page);
	// A swapped letter still finds the page.
	await page.getByPlaceholder(SEARCH).fill("sidebra");
	await page.getByRole("option", { name: "Sidebar, Minimal pass" }).click();
	await page.getByLabel("Page content").getByText("Rows are text").waitFor();

	await openPalette(page);
	const recent = group(page, "Recent");
	const top = option(recent, "Top bar");
	await top.waitFor();
	await option(group(page, "Recent searches"), "sidebra").waitFor();
	await shot?.("recent");

	await pressOn(page, top, "Remove Top bar from recent", variant);
	await top.waitFor({ state: "detached" });
	await note(page, "Removed “Top bar”").waitFor();
	await shot?.("removed");
	await undo(page);
	await top.waitFor();
	await note(page, "Put back").waitFor();

	if (!variant.mobile) {
		await top.hover();
		await page.getByPlaceholder(SEARCH).focus();
		await page.keyboard.press("Delete");
		await top.waitFor({ state: "detached" });
		await page.keyboard.press("ControlOrMeta+z");
		await top.waitFor();
	}

	await pressOn(page, top, "Pin Top bar", variant);
	await option(group(page, "Pinned"), "Top bar").waitFor();
	await page.keyboard.press("Escape");
	await page.getByPlaceholder(SEARCH).waitFor({ state: "detached" });

	// It is still there after a reload.
	await page.reload();
	await page.getByLabel("Page content").getByText("Rows are text").waitFor();
	await openPalette(page);
	await option(group(page, "Pinned"), "Top bar").waitFor();
};

/** "Move to…" in the menu of a page in the sidebar, or in the drawer on a phone. */
const openMove = async (
	page: Page,
	path: string,
	{ mobile }: Variant
): Promise<void> => {
	const rows = mobile ? page.getByRole("dialog") : page.locator("aside");
	const row = rows.locator(`[data-tree-path="${path}"] [data-row-main]`);
	// The drawer stays open after a move.
	if (mobile && !(await row.isVisible())) {
		await page.getByRole("button", { name: "Open pages" }).click();
	}
	await row.click({ button: "right" });
	await page.getByRole("menuitem", { name: "Move to…" }).click();
	await page.getByPlaceholder("Search pages").waitFor();
	await page.waitForTimeout(SETTLE_MS);
};

const move: Scene["act"] = async (page, { shot, variant }) => {
	await writePages(page, variant);
	// On a phone the drawer the page was opened from is still closing.
	await page.getByRole("dialog").waitFor({ state: "detached" });
	await openMove(page, "Top bar.md", variant);
	await page.getByRole("option", { exact: true, name: "Minimal pass" }).click();
	await expectInFile(page, "Minimal pass/Top bar.md", "The save dot");

	await openMove(page, "Minimal pass/Top bar.md", variant);
	// The page it is in already is no place to move it to.
	await page.getByRole("option", { exact: true, name: "Top level" }).click();
	await expectInFile(page, "Top bar.md", "The save dot");

	await openMove(page, "Top bar.md", variant);
	const last = option(group(page, "Recent"), "Minimal pass");
	await last.waitFor();
	await shot?.("recent");
	await pressOn(page, last, "Remove Minimal pass from recent", variant);
	await note(page, "Removed “Minimal pass”").waitFor();
	await undo(page);
	await last.waitFor();
	await pressOn(page, last, "Pin Minimal pass", variant);
	await option(group(page, "Pinned"), "Minimal pass").waitFor();
};

const icon: Scene["act"] = async (page, { shot, variant }) => {
	await writePages(page, variant);
	await page.locator('[aria-label="Page title"]').hover();
	await page.getByRole("button", { name: "Add icon" }).click();
	const change = page.getByRole("button", { name: "Change icon" });
	await change.click();
	const find = page.getByRole("textbox", { name: "Search emoji" });
	await find.fill("rocket");
	await page.getByRole("button", { exact: true, name: "Rocket" }).click();
	await change.click();

	const recent = page.locator('[data-emoji-grid="recent"]');
	const rocket = recent.locator('[data-recent="🚀"]');
	await rocket.waitFor();
	await page.getByRole("button", { exact: true, name: "Edit" }).click();
	await page.waitForTimeout(SETTLE_MS);
	await shot?.("edit");
	await rocket.click();
	await rocket.waitFor({ state: "detached" });
	await note(page, "Removed 🚀").waitFor();
	await undo(page);
	await rocket.waitFor();
	const scrolled = await page
		.locator('[data-slot="popover-content"]')
		.evaluate((panel) => panel.scrollTop);
	if (scrolled > 0) {
		throw new Error(`Undo was below the edge: scrolled ${scrolled}px`);
	}
	await page.getByRole("button", { exact: true, name: "Done" }).click();

	if (!variant.mobile) {
		await rocket.focus();
		await page.keyboard.press("Delete");
		await rocket.waitFor({ state: "detached" });
		await page.keyboard.press("ControlOrMeta+z");
		await rocket.waitFor();
	}
};

export const PICKER_SCENES: Scene[] = [
	{ act: search, fresh: true, name: "picker-search" },
	{ act: move, fresh: true, name: "picker-move" },
	{ act: icon, fresh: true, name: "picker-icon" },
];
