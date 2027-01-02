// biome-ignore-all lint/performance/noAwaitInLoops: every step waits for the one before it
/**
 * Two copies of the installed Windows app on one computer, each with its own folder, that pair in
 * Settings > Sync and then edit the same page, as a person does it: with clicks and keys, over the
 * WebView's debugging port. Prints a table with how long each step took, and keeps pictures of
 * every step in light and dark.
 * Usage: node scripts/sync/two-apps.ts <app> <second app> <ground-sync_<version>_windows-x64.gz> <pictures>
 * (.github/workflows/desktop-sync.yml sets the two apps up.)
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { argv, env, exit, stdout } from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import { chromium, type Page } from "@playwright/test";

const [first = "", second = "", packed = "", pictures = "pictures"] =
	argv.slice(2);
const LIMIT_MS = 60_000;
/** An edit has to be on the other device within this time. */
const SECONDS_MS = 10_000;
/** The first start of the app on a fresh machine. */
const START_MS = 180_000;
const PAGE = "Trip plan.md";
const ONLINE = /1 of 1 device online/;

const base = mkdtempSync(join(tmpdir(), "ground-apps-"));
const SIDES = {
	desk: { exe: first, name: "Desk", port: 9333 },
	laptop: { exe: second, name: "Laptop", port: 9334 },
} as const;
type Side = keyof typeof SIDES;

const config = join(env.APPDATA ?? ".", "ai.amajor.ground");
const say = (line: string) => stdout.write(`${line}\n`);

const check = (holds: boolean, what: string): void => {
	if (!holds) {
		throw new Error(what);
	}
};

const wait = async <T>(
	what: string,
	look: () => Promise<T | false | null | undefined>,
	limit = LIMIT_MS
): Promise<T> => {
	const end = Date.now() + limit;
	while (Date.now() < end) {
		const found = await look().catch(() => null);
		if (found) {
			return found;
		}
		await sleep(50);
	}
	throw new Error(`${what} did not happen within ${limit / 1000} s`);
};

const timed = async (
	what: string,
	limit: number,
	work: () => Promise<unknown>
): Promise<void> => {
	const from = Date.now();
	await work();
	const ms = Date.now() - from;
	say(`| ${what} | ${ms} ms |`);
	check(ms <= limit, `${what} took ${ms} ms`);
};

/** The sync program at the place where the app keeps it, as after its download. */
const placeProgram = (): void => {
	const [, version = ""] = basename(packed).split("_");
	const bytes = readFileSync(packed);
	const home = join(config, "sync", version);
	mkdirSync(home, { recursive: true });
	writeFileSync(join(home, "ground-sync.exe"), gunzipSync(bytes));
	say(`Sync ${version}, a download of ${(bytes.length / 1e6).toFixed(1)} MB\n`);
};

const folderOf = (side: Side): string => join(base, SIDES[side].name);
const onDisk = (side: Side): Promise<string> =>
	readFile(join(folderOf(side), PAGE), "utf8").catch(() => "");

/** Starts one app on its folder. Both keep their list of folders in one file, read at the start. */
const start = async (side: Side): Promise<Page> => {
	const { exe, name, port } = SIDES[side];
	writeFileSync(
		join(config, "folders.json"),
		JSON.stringify({
			current: name,
			folders: [{ id: name, path: folderOf(side), removed: false }],
		})
	);
	spawn(exe, { stdio: "ignore" });
	const page = await wait(
		`${name}'s window`,
		async () => {
			const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
			return browser.contexts()[0]?.pages()[0];
		},
		START_MS
	);
	page.setDefaultTimeout(LIMIT_MS);
	await page.locator("aside [data-tree-path]").first().waitFor({
		timeout: START_MS,
	});
	return page;
};

const shoot = async (side: Side, page: Page, step: string): Promise<void> => {
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme });
		await sleep(300);
		await page.screenshot({
			path: join(pictures, `sync-${step}-${side}-${colorScheme}.png`),
		});
	}
};

/** What the dot in the top bar says about sync when the pointer rests on it. */
const dotSays = async (page: Page, words: string): Promise<void> => {
	const dot = page.locator(`[role="status"][title*="${words}"]`).first();
	await dot.waitFor({ state: "attached", timeout: LIMIT_MS });
	const said = (await dot.getAttribute("title")) ?? "";
	say(`| The dot in the top bar | ${said.replaceAll("\n", ", ")} |`);
};

const press = (page: Page, name: string): Promise<void> =>
	page.getByRole("button", { exact: true, name }).click();

const openSync = async (side: Side, page: Page): Promise<void> => {
	await page
		.locator("aside")
		.getByRole("button", { exact: true, name: SIDES[side].name })
		.first()
		.click();
	await page.getByRole("menuitem", { name: "Settings" }).click();
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.getByRole("button", { exact: true, name: "Sync" })
		.click();
};

const flipSync = (page: Page): Promise<void> =>
	page.getByRole("switch", { name: "Sync this folder" }).click();

const turnOn = async (side: Side, page: Page): Promise<void> => {
	await openSync(side, page);
	await flipSync(page);
	const name = page.getByLabel("Device name");
	await name.fill(SIDES[side].name);
	await name.press("Enter");
};

const content = (page: Page) => page.getByLabel("Page content");

const openPage = async (page: Page): Promise<void> => {
	await page
		.locator(`aside [data-tree-path="${PAGE}"] [data-row-main]`)
		.click();
	await content(page).getByText("Kyoto").waitFor();
};

/** Types at the end of the line that has these words. */
const add = async (page: Page, line: string, words: string): Promise<void> => {
	await content(page).getByText(line).click();
	await page.keyboard.press("End");
	await page.keyboard.type(words);
};

const shows = (page: Page, words: string): Promise<void> =>
	content(page).getByText(words).waitFor();

const programs = (image: string): number =>
	spawnSync("tasklist", ["/FI", `IMAGENAME eq ${image}`, "/NH"], {
		encoding: "utf8",
	}).stdout.split(image).length - 1;

mkdirSync(pictures, { recursive: true });
mkdirSync(config, { recursive: true });
for (const side of ["desk", "laptop"] as const) {
	mkdirSync(folderOf(side));
}
writeFileSync(
	join(folderOf("desk"), PAGE),
	"## Places\n\nKyoto, then Nara.\n\nOsaka at the end.\n"
);
writeFileSync(
	join(folderOf("laptop"), "Packing list.md"),
	"- Passport\n- Umbrella\n"
);

const open: Partial<Record<Side, Page>> = {};

const steps = async (): Promise<void> => {
	placeProgram();
	const desk = await start("desk");
	open.desk = desk;
	const laptop = await start("laptop");
	open.laptop = laptop;
	say("| Step | Time |");
	say("|---|---|");

	await timed("Sync is on in both", LIMIT_MS, async () => {
		await turnOn("desk", desk);
		await turnOn("laptop", laptop);
	});
	await shoot("desk", desk, "1-on");

	await press(desk, "Show a code");
	const code = (await desk.getByLabel("Pairing code").textContent()) ?? "";
	await shoot("desk", desk, "2-code");
	await press(laptop, "Enter a code");
	await laptop.getByLabel("Code from the other device").fill(code);
	await shoot("laptop", laptop, "2-enter");
	await timed("Both show a number", LIMIT_MS, async () => {
		await press(laptop, "Connect");
		const numbers = await Promise.all(
			[desk, laptop].map((page) =>
				page.getByLabel("Number to check").textContent()
			)
		);
		check(numbers[0] === numbers[1], `The numbers differ: ${numbers}`);
	});
	await shoot("desk", desk, "3-number");
	await timed("Paired", LIMIT_MS, async () => {
		await press(desk, "They match");
		await press(laptop, "They match");
		await desk.getByText("Paired with Laptop").waitFor();
		await laptop.getByText("Paired with Desk").waitFor();
	});
	await shoot("laptop", laptop, "4-paired");
	for (const page of [desk, laptop]) {
		await press(page, "Done");
		await page.getByRole("listitem").getByText("Online").waitFor();
	}
	await shoot("desk", desk, "5-devices");
	for (const page of [desk, laptop]) {
		await press(page, "Close settings");
		await page.getByRole("status", { name: ONLINE }).waitFor();
	}

	await timed("Each has the other's pages", LIMIT_MS, async () => {
		await desk.locator('aside [data-tree-path="Packing list.md"]').waitFor();
		await openPage(laptop);
	});
	await openPage(desk);
	await add(desk, "Kyoto, then Nara.", " Two nights each.");
	await timed("An edit shows on the other open page", SECONDS_MS, () =>
		shows(laptop, "Kyoto, then Nara. Two nights each.")
	);
	await add(laptop, "Osaka at the end.", " Book the hotel.");
	await timed("And one the other way", SECONDS_MS, () =>
		shows(desk, "Osaka at the end. Book the hotel.")
	);
	await shoot("desk", desk, "6-page");
	await shoot("laptop", laptop, "6-page");
	await dotSays(desk, "1 of 1 device online");

	// The laptop goes offline; both go on writing.
	await openSync("laptop", laptop);
	await flipSync(laptop);
	await wait("The end of the laptop's sync", () =>
		Promise.resolve(programs("ground-sync.exe") === 1)
	);
	await press(laptop, "Close settings");
	await add(desk, "Kyoto, then Nara.", " Temples first.");
	await add(laptop, "Osaka at the end.", " Ask about breakfast.");
	await wait("Both edits in their files", async () =>
		[
			(await onDisk("desk")).includes("Temples first."),
			(await onDisk("laptop")).includes("Ask about breakfast."),
		].every(Boolean)
	);
	check(
		!(await onDisk("laptop")).includes("Temples first."),
		"The laptop was not offline"
	);
	await dotSays(desk, "No devices online");
	await openSync("laptop", laptop);
	await timed("Edits made while apart are in both", LIMIT_MS, async () => {
		await flipSync(laptop);
		await wait("The same file on both", async () => {
			const [here, there] = await Promise.all([
				onDisk("desk"),
				onDisk("laptop"),
			]);
			return (
				here === there &&
				here.includes(
					"Kyoto, then Nara. Two nights each. Temples first.\n\nOsaka at the end. Book the hotel. Ask about breakfast."
				)
			);
		});
		await shows(desk, "Ask about breakfast.");
		await shows(laptop, "Temples first.");
	});
	await press(laptop, "Close settings");
	await shoot("laptop", laptop, "7-merged");

	// Closing the window as a person does ends sync with it.
	await timed("Sync ends with the apps", LIMIT_MS, async () => {
		for (const { exe } of Object.values(SIDES)) {
			spawnSync("taskkill", ["/IM", basename(exe)]);
		}
		await wait("The end of sync", () =>
			Promise.resolve(programs("ground-sync.exe") === 0)
		);
	});
	say("\nEvery step passed.");
};

try {
	await steps();
} catch (error) {
	say(`\nFAILED: ${error instanceof Error ? error.message : error}`);
	for (const side of ["desk", "laptop"] as const) {
		const page = open[side];
		if (page) {
			await shoot(side, page, "0-failed").catch(() => undefined);
		}
		say(`\n${PAGE} on the ${side}:\n\n${await onDisk(side)}`);
	}
	const log = join(env.LOCALAPPDATA ?? ".", "ai.amajor.ground/logs/ground.log");
	say((await readFile(log, "utf8").catch(() => "")).slice(-6000));
	exit(1);
}
// The connections to the two apps would keep the script open.
exit(0);
