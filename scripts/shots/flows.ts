import type { Page } from "@playwright/test";
import {
	expectInFile,
	expectNoFile,
	guideOpen,
	readFile,
	saved,
	type WorkspaceFile,
	writeFiles,
} from "./database";
import { sampleFiles, zip } from "./samples";
import {
	mockChatModel,
	notionExport,
	openWorkspaceMenu,
	type Scene,
	type Variant,
} from "./scenes";

/**
 * The flows the docs describe that no other scene walks (#5): each does what a
 * person does, and reads the workspace's files to see that it happened.
 */

const FILES: WorkspaceFile[] = [
	["Plan.md", "## Goals\n\nShip it this week.\n"],
	["Plan/Tasks.md", "- [ ] Write the notes\n"],
	["Notes.md", "## From the call\n\nEverybody agreed.\n"],
	["Ideas.md", "A list of ideas.\n"],
];

const openFiles = async (page: Page): Promise<void> => {
	await guideOpen(page);
	await writeFiles(page, FILES);
	await page.reload();
	await row(page, "Plan.md").waitFor();
};

const row = (page: Page, path: string) =>
	page.locator(`aside [data-tree-path="${path}"] [data-row-main]`);

const openPage = async (page: Page, path: string, text: string) => {
	await row(page, path).click();
	await body(page).getByText(text).waitFor();
};

const body = (page: Page) => page.getByLabel("Page content");

const menuItem = (page: Page, name: string) =>
	page.getByRole("menuitem", { name });

const rowMenu = async (page: Page, path: string, item: string) => {
	await row(page, path).click({ button: "right" });
	await menuItem(page, item).click();
};

const expect = (holds: boolean, what: string): void => {
	if (!holds) {
		throw new Error(what);
	}
};

/** Rename, duplicate, move by menu and by drag, several at once, and a reload. */
const pages = async (page: Page): Promise<void> => {
	await openFiles(page);

	await openPage(page, "Notes.md", "Everybody agreed");
	await row(page, "Notes.md").press("F2");
	await page.locator('[aria-label="Page title"]:focus').waitFor();
	await page.keyboard.type("Minutes");
	await page.keyboard.press("Enter");
	await expectInFile(page, "Minutes.md", "Everybody agreed");
	await expectNoFile(page, "Notes.md");

	await rowMenu(page, "Minutes.md", "Duplicate");
	await expectInFile(page, "Minutes 1.md", "Everybody agreed");

	await rowMenu(page, "Minutes 1.md", "Move to…");
	await page.getByRole("textbox", { name: "Search pages" }).fill("Plan");
	await page.keyboard.press("Tab");
	await page
		.getByRole("dialog")
		.getByRole("button", { exact: true, name: "Plan" })
		.click();
	await expectInFile(page, "Plan/Minutes 1.md", "Everybody agreed");
	await expectNoFile(page, "Minutes 1.md");

	await row(page, "Ideas.md").dragTo(row(page, "Plan.md"));
	await expectInFile(page, "Plan/Ideas.md", "A list of ideas");

	await rowMenu(page, "Plan.md", "New page inside");
	await page.locator('[aria-label="Page title"]:focus').waitFor();
	await page.keyboard.type("Budget");
	await page.keyboard.press("Enter");
	await page.keyboard.type("Nothing spent yet.");
	await expectInFile(page, "Plan/Budget.md", "Nothing spent yet.");

	// Several at once, and back again.
	await row(page, "Minutes.md").click();
	await row(page, "Plan.md").click({ modifiers: ["ControlOrMeta"] });
	await rowMenu(page, "Plan.md", "Move 2 pages to trash");
	await page.getByText("Moved 2 pages to trash").waitFor();
	await expectNoFile(page, "Plan/Budget.md");
	await page.getByRole("button", { name: "Undo" }).click();
	await expectInFile(page, "Plan/Budget.md", "Nothing spent yet.");
	await expectInFile(page, "Minutes.md", "Everybody agreed");

	await page.reload();
	await row(page, "Minutes.md").waitFor();
	await openPage(page, "Plan.md", "Ship it this week");
};

/** To the trash by key and by menu; Undo, Restore and Delete forever. */
const trash = async (page: Page, variant: Variant): Promise<void> => {
	const openTrash = async () => {
		await openWorkspaceMenu(page, variant);
		await menuItem(page, "Trash").click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Restore" })
			.waitFor();
	};
	await openFiles(page);
	await openPage(page, "Ideas.md", "A list of ideas");
	await row(page, "Ideas.md").press("Delete");
	await page.getByText("Moved to trash").waitFor();
	await expectNoFile(page, "Ideas.md");
	await page.getByRole("button", { name: "Undo" }).click();
	await expectInFile(page, "Ideas.md", "A list of ideas");

	await rowMenu(page, "Plan.md", "Move to trash");
	await expectNoFile(page, "Plan/Tasks.md");
	await openTrash();
	await page
		.getByRole("dialog")
		.getByText("1 subpage", { exact: true })
		.waitFor();
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Restore" })
		.click();
	await expectInFile(page, "Plan/Tasks.md", "Write the notes");
	await page.keyboard.press("Escape");
	await page.getByRole("dialog").waitFor({ state: "hidden" });

	await rowMenu(page, "Ideas.md", "Move to trash");
	await expectNoFile(page, "Ideas.md");
	await openTrash();
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("button", { exact: true, name: "Delete" }).click();
	await dialog.getByRole("button", { name: "Delete forever" }).click();
	await dialog.getByText("Ideas").waitFor({ state: "hidden" });
	await expectNoFile(page, ".trash/Ideas.md");
};

/** Markdown typed as text, undo, block selection, the block menu, and a reload. */
const writing = async (page: Page): Promise<void> => {
	await openFiles(page);
	await page
		.locator("aside")
		.getByRole("button", { exact: true, name: "New page" })
		.click();
	await page.locator('[aria-label="Page title"]:focus').waitFor();
	await page.keyboard.type("Journal");
	await page.keyboard.press("Enter");
	const type = (text: string) => page.keyboard.type(text, { delay: 15 });
	const enter = () => page.keyboard.press("Enter");
	await type("## Monday");
	await enter();
	await type("A **bold** word, an *italic* one, `code` and ==marked== text.");
	await enter();
	await type("- first");
	await enter();
	await type("second");
	await enter();
	await enter();
	await type("[] a task");
	await enter();
	await enter();
	await type("> a quote");
	await enter();
	await enter();
	await type("The last line");
	const file = "Journal.md";
	for (const text of [
		"## Monday",
		"**bold**",
		"`code`",
		"==marked==",
		"- first\n- second",
		"- [ ] a task",
		"> a quote",
		"The last line",
	]) {
		// biome-ignore lint/performance/noAwaitInLoops: one file is read at a time
		await expectInFile(page, file, text);
	}

	// Tick the to-do.
	await body(page).getByRole("checkbox").click();
	await expectInFile(page, file, "- [x] a task");

	// Select the block being typed in, duplicate it, and take that back.
	const copies = async () =>
		((await readFile(page, file)) ?? "").split("The last line").length - 1;
	await body(page).getByText("The last line").click();
	await page.keyboard.press("Escape");
	await page.keyboard.press("ControlOrMeta+d");
	await saved(page);
	expect((await copies()) === 2, `Ctrl D made ${await copies()} of the block`);
	await page.keyboard.press("Delete");
	await saved(page);
	expect((await copies()) === 1, `Delete left ${await copies()} of the block`);

	// The block menu turns the line into a heading; Ctrl Z turns it back.
	await body(page).getByText("The last line").hover();
	await page
		.locator('[class~="group/block"]')
		.filter({ hasText: "The last line" })
		.getByRole("button", { name: "Drag to move, click for options" })
		.click();
	await menuItem(page, "Turn into").click();
	await menuItem(page, "Heading 2").click();
	await expectInFile(page, file, "## The last line");
	await body(page).getByText("The last line").click();
	await page.keyboard.press("ControlOrMeta+z");
	await saved(page);
	const undone = (await readFile(page, file)) ?? "";
	expect(!undone.includes("## The last line"), "Ctrl Z did not undo");

	await page.reload();
	await body(page).getByText("The last line").waitFor();
	await body(page).locator("strong").getByText("bold").waitFor();
};

/** A subpage and a file from the slash menu, and the ways back through pages. */
const linked = async (page: Page): Promise<void> => {
	const samples = await sampleFiles(page);
	await openFiles(page);
	await openPage(page, "Ideas.md", "A list of ideas");
	await body(page).getByText("A list of ideas").click();
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.type("/file", { delay: 30 });
	const chooser = page.waitForEvent("filechooser");
	await page.getByRole("option", { exact: true, name: "File" }).click();
	await (await chooser).setFiles({
		buffer: Buffer.from(samples["Harbour.png"] as string, "base64"),
		mimeType: "image/png",
		name: "Harbour.png",
	});
	await body(page).locator("img").waitFor();
	await expectInFile(page, "Ideas.md", "Harbour");

	await openPage(page, "Notes.md", "Everybody agreed");
	await body(page).getByText("Everybody agreed").click();
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.type("/page", { delay: 30 });
	await page.getByRole("option", { exact: true, name: "Page" }).click();
	await page.locator('[aria-label="Page title"]:focus').waitFor();
	await page.keyboard.type("Follow up");
	await page.keyboard.press("Enter");
	await page.keyboard.type("Call them on Friday.");
	await expectInFile(page, "Notes/Follow up.md", "Call them on Friday.");
	await expectInFile(page, "Notes.md", "Follow up");

	await page
		.locator("header")
		.getByRole("button", { exact: true, name: "Notes" })
		.click();
	await body(page).getByText("Everybody agreed").waitFor();
	await body(page).getByText("Follow up").click();
	await body(page).getByText("Call them on Friday.").waitFor();
};

/** Icon and cover: add, change, remove, and both are in the page's file. */
const look = async (page: Page): Promise<void> => {
	const file = "Plan.md";
	await openFiles(page);
	await openPage(page, file, "Ship it this week");
	await page.locator('[aria-label="Page title"]').hover();
	await page.getByRole("button", { name: "Add icon" }).click();
	await expectInFile(page, file, "icon:");
	await page.getByRole("button", { name: "Change icon" }).click();
	await page.getByRole("textbox", { name: "Search emoji" }).fill("rocket");
	await page.getByRole("button", { exact: true, name: "Rocket" }).click();
	await expectInFile(page, file, "🚀");
	await page.locator('[aria-label="Page title"]').hover();
	await page.getByRole("button", { name: "Add cover" }).click();
	await expectInFile(page, file, "cover:");
	const change = page.getByRole("button", { name: "Change cover" });
	await change.hover();
	await change.click();
	await page.getByRole("button", { exact: true, name: "Blue" }).click();
	await expectInFile(page, file, "cover: blue");
	await page.reload();
	await page.getByRole("button", { name: "Change icon" }).waitFor();
	await page.getByText("🚀").first().waitFor();
};

/** Every shortcut that works anywhere, and the theme from the palette. */
const shortcuts = async (page: Page, { scheme }: Variant): Promise<void> => {
	await openFiles(page);
	await openPage(page, "Plan.md", "Ship it this week");
	await page.keyboard.press("ControlOrMeta+k");
	const search = page.getByPlaceholder("Search pages or type a command");
	await search.fill("agreed");
	await page
		.getByRole("option", { name: "Notes" })
		.filter({ hasText: "agreed" })
		.first()
		.waitFor();
	await page.keyboard.press("Enter");
	await body(page).getByText("Everybody agreed").waitFor();

	await page.keyboard.press("ControlOrMeta+k");
	await search.fill("Shopping list");
	await page.keyboard.press("ControlOrMeta+Enter");
	await expectInFile(page, "Shopping list.md", "");

	await page.keyboard.press("ControlOrMeta+j");
	await page.getByRole("textbox", { name: "Question" }).waitFor();
	await page.keyboard.press("ControlOrMeta+j");
	await page
		.getByRole("textbox", { name: "Question" })
		.waitFor({ state: "hidden" });

	await page.keyboard.press("ControlOrMeta+,");
	await page.getByRole("navigation", { name: "Settings sections" }).waitFor();
	await page.keyboard.press("Escape");
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.waitFor({ state: "hidden" });

	await page.keyboard.press("ControlOrMeta+\\");
	await page.getByRole("button", { name: "Show sidebar" }).waitFor();
	await page.keyboard.press("ControlOrMeta+\\");
	await row(page, "Plan.md").waitFor();

	// A test browser follows the system until the palette switches the theme.
	const other = scheme === "dark" ? "light" : "dark";
	await page.keyboard.press("ControlOrMeta+k");
	await search.fill(`${other} theme`);
	await page.getByRole("option", { name: `Switch to ${other} theme` }).click();
	await page.locator(`html.${other}`).waitFor({ state: "attached" });
	await page.reload();
	await page.locator(`html.${other}`).waitFor({ state: "attached" });
};

/** Export one page and everything, then import what came out into a new workspace. */
const moveOut = async (page: Page, variant: Variant): Promise<void> => {
	const take = async (what: string) => {
		const dialog = page.getByRole("dialog");
		await dialog.getByText(what, { exact: true }).click();
		const coming = page.waitForEvent("download");
		await dialog.getByRole("button", { exact: true, name: "Export" }).click();
		const file = await coming;
		await dialog.waitFor({ state: "hidden" });
		const chunks: Buffer[] = [];
		for await (const chunk of await file.createReadStream()) {
			chunks.push(chunk as Buffer);
		}
		return { buffer: Buffer.concat(chunks), name: file.suggestedFilename() };
	};
	await openFiles(page);
	await openPage(page, "Notes.md", "Everybody agreed");
	await page.getByRole("button", { name: "Page actions" }).click();
	await menuItem(page, "Export").click();
	const one = await take("This page");
	expect(one.name === "Notes.md", `One page came as ${one.name}`);
	expect(
		one.buffer.toString().includes("Everybody agreed"),
		"The exported page lost its text"
	);

	await openWorkspaceMenu(page, variant);
	await menuItem(page, "Export workspace").click();
	const all = await take("Whole workspace");
	expect(all.name.endsWith(".zip"), `The workspace came as ${all.name}`);

	await rowMenu(page, "Plan.md", "Move to trash");
	await expectNoFile(page, "Plan/Tasks.md");
	await openWorkspaceMenu(page, variant);
	await menuItem(page, "Import Markdown").click();
	await page.locator('input[type="file"][accept]').setInputFiles({
		buffer: all.buffer,
		mimeType: "application/zip",
		name: all.name,
	});
	await page.getByRole("button", { name: "Open imported pages" }).click();
	await page
		.locator("aside [data-row-main]")
		.getByText("Plan", { exact: true })
		.first()
		.waitFor();
};

/** A Notion export, one page left out: the files, a grid with its rows, and a row's page. */
const notion = async (page: Page, variant: Variant): Promise<void> => {
	await guideOpen(page);
	await openWorkspaceMenu(page, variant);
	await menuItem(page, "Import from Notion").click();
	await page.locator('input[type="file"][accept=".zip"]').setInputFiles({
		buffer: zip(notionExport()),
		mimeType: "application/zip",
		name: "Notion export.zip",
	});
	const dialog = page.getByRole("dialog");
	await dialog.getByText("Trip to Lisbon").click();
	await dialog.getByRole("button", { exact: true, name: "Import" }).click();
	await dialog.getByRole("button", { name: "Open imported pages" }).click();
	await dialog.waitFor({ state: "hidden" });
	await expectNoFile(page, "Trip to Lisbon.md");
	await expectInFile(page, "Product roadmap.md", "> [!note]");
	await expectInFile(
		page,
		"Product roadmap/Launch checklist.md",
		"- [x] Release notes"
	);
	await expectInFile(
		page,
		"Product roadmap/Roadmap/Offline sync.md",
		"In progress"
	);
	await expectInFile(page, "Meeting notes/Weekly sync.md", "Offline sync");
	await page.goto(
		new URL(
			`/?page=${encodeURIComponent("Product roadmap/Roadmap.md")}`,
			page.url()
		).href
	);
	const grid = page.locator("main article");
	for (const text of ["Shared workspaces", "Maya", "Quarter"]) {
		// biome-ignore lint/performance/noAwaitInLoops: the grid fills in once
		await grid.getByText(text).first().waitFor();
	}
};

/** AI writing on selected text and from the slash menu. The answers are MOCKED. */
const writingHelp = async (page: Page): Promise<void> => {
	const better = "Everybody on the call said yes.";
	const shorter = "All said yes.";
	const summary = "- The call ended in a yes";
	await mockChatModel(page, [better, shorter, summary, "Not wanted"]);
	await openFiles(page);
	await openPage(page, "Notes.md", "Everybody agreed");
	const panel = page.getByRole("dialog", { name: "AI writing" });
	const select = async (words: string) => {
		await body(page).getByText(words).click({ clickCount: 3 });
		await page.locator('[data-slot="ask-ai-selection"]').click();
	};
	await select("Everybody agreed.");
	await panel.getByRole("option", { name: "Improve writing" }).click();
	await panel.getByText(better).waitFor();
	await panel.getByRole("textbox", { name: "Ask for changes" }).fill("Shorter");
	await page.keyboard.press("Enter");
	await panel.getByText(shorter).waitFor();
	await panel.getByRole("button", { name: "Replace selection" }).click();
	await panel.waitFor({ state: "hidden" });
	await expectInFile(page, "Notes.md", shorter);
	const text = (await readFile(page, "Notes.md")) ?? "";
	expect(!text.includes("Everybody agreed"), "The old text stayed");

	await body(page).getByText(shorter).click();
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.type("/summ", { delay: 30 });
	await page.getByRole("option", { name: "Summarize page" }).click();
	await panel.getByRole("button", { exact: true, name: "Insert" }).click();
	await expectInFile(page, "Notes.md", summary);

	await select(shorter);
	await panel.getByRole("option", { name: "Make longer" }).click();
	await panel.getByText("Not wanted").waitFor();
	await panel.getByRole("button", { name: "Discard" }).click();
	await panel.waitFor({ state: "hidden" });
	await saved(page);
	const after = (await readFile(page, "Notes.md")) ?? "";
	expect(!after.includes("Not wanted"), "Discard kept the answer");
};

const flow = (
	name: string,
	act: (page: Page, variant: Variant) => Promise<void>
): Scene => ({
	act: (page, { variant }) => act(page, variant),
	fresh: true,
	name: `flow-${name}`,
	only: "desktop",
});

export const FLOW_SCENES: Scene[] = [
	flow("pages", pages),
	flow("trash", trash),
	flow("writing", writing),
	flow("linked", linked),
	flow("look", look),
	flow("shortcuts", shortcuts),
	flow("export", moveOut),
	flow("notion", notion),
	flow("ai", writingHelp),
];
