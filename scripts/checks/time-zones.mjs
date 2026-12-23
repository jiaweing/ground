// "Saved at" in the live web app follows the reader's time zone, also when it
// changes while the app is open: types a line, reads the time, moves the open
// browser to another zone, types again. On a desktop and a phone screen, in a
// fresh browser each, so no one's notes are touched.
//
// Run by .github/workflows/time-zones.yml.

import { appendFileSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const APP = "https://app.ground.jiaweing.com/";
const JOURNEYS = [
	["Asia/Tokyo", "America/Los_Angeles"],
	["America/Los_Angeles", "Asia/Tokyo"],
];
const SCREENS = {
	desktop: { height: 800, width: 1280 },
	phone: { hasTouch: true, height: 844, isMobile: true, width: 390 },
};
const TIME = /at (\d{1,2}:\d{2}\s?(?:AM|PM))/;
mkdirSync("pictures", { recursive: true });

const clock = (moment, timeZone) =>
	new Date(moment)
		.toLocaleTimeString("en-US", {
			hour: "numeric",
			minute: "2-digit",
			timeZone,
		})
		.replace(/\s/g, " ");

const browser = await puppeteer.launch({
	args: ["--no-sandbox", "--lang=en-US"],
	executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
});

/** Types a line, waits for the save and returns the time the app shows. */
const save = async (page, screen) => {
	await page.focus('[aria-label="Page title"]');
	await page.keyboard.press("End");
	await page.keyboard.type("a");
	await new Promise((done) => setTimeout(done, 4000));
	if (screen === "phone") {
		await page.click('[aria-label="Page actions"]');
		await new Promise((done) => setTimeout(done, 500));
	}
	const texts = await page.$$eval('[role="status"]', (all) =>
		all.map((item) => `${item.title} ${item.textContent}`)
	);
	return texts
		.map((text) => TIME.exec(text)?.[1].replace(/\s/g, " "))
		.find(Boolean);
};

const travel = async (zones, screen) => {
	const context = await browser.createBrowserContext();
	const page = await context.newPage();
	await page.setViewport(SCREENS[screen]);
	const rows = [];
	for (const [step, zone] of zones.entries()) {
		await page.emulateTimezone(zone);
		if (step === 0) {
			await page.goto(APP, { timeout: 45_000, waitUntil: "load" });
			await page.waitForSelector('[aria-label="Page title"]');
		}
		const from = Date.now();
		const shown = await save(page, screen);
		const right = [from, Date.now()].some(
			(moment) => clock(moment, zone) === shown
		);
		await page.screenshot({
			path: `pictures/${screen}-${zones[0].split("/")[1]}-${step + 1}.png`,
		});
		await page.keyboard.press("Escape");
		const when = step === 0 ? "app opened here" : "moved here, app still open";
		rows.push({ right, screen, shown, utc: clock(from, "UTC"), when, zone });
	}
	await context.close();
	return rows;
};

const rows = (
	await Promise.all(
		JOURNEYS.flatMap((zones) =>
			Object.keys(SCREENS).map((screen) => travel(zones, screen))
		)
	)
).flat();
await browser.close();

const table = [
	"| Screen | Browser zone | | UTC | Saved at | Result |",
	"| --- | --- | --- | --- | --- | --- |",
	...rows.map(
		(row) =>
			`| ${row.screen} | ${row.zone} | ${row.when} | ${row.utc} | ${row.shown} | ${row.right ? "right" : "WRONG"} |`
	),
].join("\n");
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) {
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
}
process.exitCode = rows.every((row) => row.right) ? 0 : 1;
