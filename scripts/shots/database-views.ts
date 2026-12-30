import type { Page } from "@playwright/test";
import {
	dbArea,
	drag,
	expectInFile,
	middleOf,
	openDatabaseFiles,
	saved,
	type WorkspaceFile,
} from "./database";
import { sampleFiles } from "./samples";
import type { Scene } from "./scenes";

/**
 * A database for the views that go by dates, places and covers: trips, some
 * around today, so a calendar and a timeline have something to show on the
 * day of the shot.
 */

const TRIPS = "Trips";

const DAY_MS = 86_400_000;

/** The day so many days from today, `YYYY-MM-DD`. */
const dayAt = (offset: number): string => {
	const now = new Date();
	const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	return new Date(day + offset * DAY_MS).toISOString().slice(0, 10);
};

interface Trip {
	cover?: string;
	/** First and last day, counted from today. */
	days?: [start: number, end: number];
	icon?: string;
	place?: string;
	state: "Booked" | "Done" | "Idea";
	text?: string;
	title: string;
}

const PARIS = "Paris by train";
const KYOTO = "Kyoto in the snow";
const CABIN = "Cabin in the woods";

const TRIP_LIST: Trip[] = [
	{
		cover: "orange",
		days: [-12, -9],
		icon: "🌞",
		place: "Belém Tower, Lisbon (38.69158, -9.21598)",
		state: "Done",
		title: "Lisbon long weekend",
	},
	{
		cover: "Harbour.png",
		days: [-5, -3],
		icon: "⛵",
		place: "Nyhavn, Copenhagen (55.67978, 12.59085)",
		state: "Done",
		title: "Harbour walk",
	},
	{
		cover: "blue",
		days: [0, 3],
		icon: "🚆",
		place: "Gare du Nord, Paris (48.88088, 2.35527)",
		state: "Booked",
		title: PARIS,
	},
	{
		days: [1, 2],
		place: "Museum Island, Berlin (52.51693, 13.4018)",
		state: "Booked",
		text: "Two museums a day at most. The Neues Museum needs a time slot, the others do not.",
		title: "Museum days in Berlin",
	},
	{
		cover: "purple",
		days: [9, 19],
		icon: "⛩️",
		place: "Kiyomizu-dera, Kyoto (34.99486, 135.78503)",
		state: "Booked",
		title: KYOTO,
	},
	{
		cover: "green",
		days: [6, 7],
		icon: "🥾",
		place: "Arthur's Seat, Edinburgh (55.94408, -3.16183)",
		state: "Idea",
		title: "Up Arthur's Seat",
	},
	{
		days: [-1, 1],
		icon: "🏡",
		state: "Booked",
		text: "No signal there, so bring the paper map and enough coffee.",
		title: CABIN,
	},
	{
		icon: "🏖️",
		place: "Praia da Marinha, Lagoa (37.09013, -8.41252)",
		state: "Idea",
		title: "Somewhere warm",
	},
];

const TRIP_SCHEMA = {
	properties: [
		{ id: "title", name: "Trip", type: "title" },
		{
			id: "state",
			name: "State",
			options: [
				{ color: "gray", group: "todo", id: "idea", name: "Idea" },
				{ color: "blue", group: "in-progress", id: "booked", name: "Booked" },
				{ color: "green", group: "done", id: "done", name: "Done" },
			],
			type: "status",
		},
		{ id: "start", name: "Start", type: "date" },
		{ id: "end", name: "End", type: "date" },
		{ id: "place", name: "Place", type: "place" },
	],
	views: [
		{ id: "gallery", name: "Gallery", type: "gallery" },
		{
			dateProperty: "start",
			id: "calendar",
			name: "Calendar",
			type: "calendar",
		},
		{
			dateProperty: "start",
			endDateProperty: "end",
			id: "timeline",
			name: "Timeline",
			type: "timeline",
		},
		{ id: "map", name: "Map", placeProperty: "place", type: "map" },
	],
};

/** What Photon answered on 30 Dec 2026, the fields the app reads. */
const FOUND: Record<string, [name: string, at: number[], rest: object][]> = {
	"Nyhavn Copenhagen": [
		["Nyhavn", [12.590_885_5, 55.679_736], { city: "Copenhagen" }],
		[
			"The Memorial Anchor",
			[12.587_528_5, 55.680_634_4],
			{ city: "Copenhagen", street: "Nyhavn" },
		],
	],
	Zakopane: [
		[
			"Zakopane",
			[19.950_475_3, 49.296_911_4],
			{ country: "Poland", state: "Lesser Poland Voivodeship" },
		],
		[
			"Zakopane",
			[19.963_039_6, 49.300_767_8],
			{ city: "Zakopane", country: "Poland", street: "Smrekowa" },
		],
	],
};

/**
 * The place search answers from the list above: it is a free service that
 * turns build machines away.
 */
const answerSearch = (page: Page): Promise<unknown> =>
	page.route("https://photon.komoot.io/api/**", (route) => {
		const words = new URL(route.request().url()).searchParams.get("q") ?? "";
		const features = (FOUND[words] ?? []).map(([name, coordinates, rest]) => ({
			geometry: { coordinates, type: "Point" },
			properties: { name, ...rest },
			type: "Feature",
		}));
		return route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { features, type: "FeatureCollection" },
		});
	});

const WRITTEN_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A value as the app writes it: a day has no quotes. */
const written = (value = ""): string =>
	WRITTEN_DAY.test(value) ? value : JSON.stringify(value);

const tripPath = (title: string): string => `${TRIPS}/${title}.md`;

const tripNote = (trip: Trip): WorkspaceFile => {
	const values: Record<string, string | undefined> = {
		cover: trip.cover,
		End: trip.days && dayAt(trip.days[1]),
		icon: trip.icon,
		Place: trip.place,
		Start: trip.days && dayAt(trip.days[0]),
		State: trip.state,
	};
	const yaml = Object.entries(values)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => `${key}: ${written(value)}`)
		.join("\n");
	return [tripPath(trip.title), `---\n${yaml}\n---\n${trip.text ?? ""}\n`];
};

async function openTrips(page: Page, view: string): Promise<void> {
	const picture = (await sampleFiles(page))["Harbour.png"];
	if (!picture) {
		throw new Error("The sample files have no Harbour.png");
	}
	await openDatabaseFiles(
		page,
		TRIPS,
		[
			[
				`${TRIPS}.md`,
				`---\nid: tripsdatabase\ndatabase: ${JSON.stringify(TRIP_SCHEMA)}\n---\n`,
			],
			["Harbour.png", picture, "base64"],
			...TRIP_LIST.map(tripNote),
		],
		view
	);
}

/** The month a calendar shows. */
const monthOn = (page: Page): Promise<string | null> =>
	dbArea(page).locator("[data-month]").getAttribute("data-month");

/** A trip's bar on the timeline. */
const barOf = (page: Page, title: string) =>
	dbArea(page).locator(`[data-bar="${tripPath(title)}"]`);

/** Drags a part of a bar so many days sideways. */
async function dragDays(
	page: Page,
	mobile: boolean,
	part: { edge: boolean; title: string },
	days: { by: number; long: number }
): Promise<void> {
	const bar = barOf(page, part.title);
	const box = await bar.boundingBox();
	if (!box) {
		throw new Error(`"${part.title}" has no bar on the timeline`);
	}
	const from = part.edge
		? await middleOf(bar.locator('[data-edge="end"]'))
		: { x: box.x + box.width / 4, y: box.y + box.height / 2 };
	const to = { x: from.x + (box.width / days.long) * days.by, y: from.y };
	await drag(page, mobile, from, () => Promise.resolve(to));
	await saved(page);
}

/** Where every marker in sight is, by its name. */
const markersOn = (page: Page): Promise<Record<string, string>> =>
	dbArea(page)
		.locator("[data-marker]")
		.evaluateAll((markers) =>
			Object.fromEntries(
				markers.map((marker) => {
					const { x, y } = marker.getBoundingClientRect();
					return [
						marker.getAttribute("aria-label"),
						`${Math.round(x / 4)},${Math.round(y / 4)}`,
					];
				})
			)
		);

/** The map is there with its markers, and its tiles have come in. */
async function mapDrawn(page: Page): Promise<void> {
	await dbArea(page).locator("[data-map] canvas").waitFor();
	await dbArea(page).locator("[data-marker] > span").first().waitFor();
	await page.waitForLoadState("networkidle");
	await page.waitForTimeout(1500);
}

/** Searches for a place in the open dialog. */
async function searchPlace(page: Page, words: string): Promise<void> {
	await page.getByRole("textbox", { name: "Place" }).fill(words);
	await page.getByRole("button", { exact: true, name: "Search" }).click();
	await page.locator("[data-place]").first().waitFor();
}

export const DATABASE_VIEW_SCENES: Scene[] = [
	{
		act: async (page) => {
			await openTrips(page, "gallery");
			const cover = dbArea(page).locator('[data-card-top="image"] img');
			await cover.waitFor();
			await page.waitForTimeout(500);
			const wide = await cover.evaluate(
				(image) => (image as HTMLImageElement).naturalWidth
			);
			if (wide === 0) {
				throw new Error("The cover of a card did not load");
			}
		},
		fresh: true,
		name: "db-gallery",
	},
	{
		// A row dragged to another day is on that day after a reload, and so is
		// the month that was open.
		act: async (page, { variant: { mobile } }) => {
			await openTrips(page, "calendar");
			const day = dayAt(new Date().getDate() > 2 ? -2 : 2);
			const target = dbArea(page).locator(`[data-drop="${day}"]`);
			const row = dbArea(page).locator(`[data-drag-row="${tripPath(PARIS)}"]`);
			const onDay = async () => {
				if (mobile) {
					await target.click();
					await row.waitFor();
				} else {
					await target.getByText(PARIS).waitFor();
				}
			};
			await row.scrollIntoViewIfNeeded();
			await drag(page, mobile, await middleOf(row), () => middleOf(target));
			await onDay();
			await saved(page);
			await expectInFile(page, tripPath(PARIS), `Start: ${day}`);
			await page.reload();
			await target.waitFor();
			await onDay();
			const before = await monthOn(page);
			await dbArea(page).getByRole("button", { name: "Next month" }).click();
			await saved(page);
			const after = await monthOn(page);
			await page.reload();
			await target.or(dbArea(page).locator("[data-month]")).first().waitFor();
			const reloaded = await monthOn(page);
			if (after === before || reloaded !== after) {
				throw new Error(`Months: ${before}, then ${after}, then ${reloaded}`);
			}
			await dbArea(page)
				.getByRole("button", { exact: true, name: "Today" })
				.click();
		},
		fresh: true,
		name: "db-calendar",
	},
	{
		// The end of a bar moves the last day, the bar itself moves both, and
		// the zoom is part of the view.
		act: async (page, { variant: { mobile } }) => {
			await openTrips(page, "timeline");
			const chart = dbArea(page).locator("[data-timeline]");
			const path = tripPath(PARIS);
			await barOf(page, PARIS).waitFor();
			await barOf(page, PARIS).scrollIntoViewIfNeeded();
			await dragDays(
				page,
				mobile,
				{ edge: true, title: PARIS },
				{ by: -1, long: 4 }
			);
			await expectInFile(page, path, `End: ${dayAt(2)}`);
			await expectInFile(page, path, `Start: ${dayAt(0)}`);
			await dragDays(
				page,
				mobile,
				{ edge: false, title: PARIS },
				{ by: 2, long: 3 }
			);
			await expectInFile(page, path, `End: ${dayAt(4)}`);
			await expectInFile(page, path, `Start: ${dayAt(2)}`);
			const label = await barOf(page, PARIS)
				.getByRole("button")
				.getAttribute("aria-label");
			await dbArea(page)
				.getByRole("button", { exact: true, name: "Week" })
				.click();
			await saved(page);
			await page.reload();
			await barOf(page, PARIS).waitFor();
			const zoom = await chart.getAttribute("data-timeline");
			const again = await barOf(page, PARIS)
				.getByRole("button")
				.getAttribute("aria-label");
			if (zoom !== "week" || again !== label) {
				throw new Error(
					`After the reload: ${zoom}, "${again}", not "${label}"`
				);
			}
			await dbArea(page)
				.getByRole("button", { exact: true, name: "Month" })
				.click();
		},
		fresh: true,
		name: "db-timeline",
	},
	{
		// The map opens where it was left. Closer in, a wide map has no marker in
		// sight, so it goes the other way there.
		act: async (page, { variant: { mobile } }) => {
			await openTrips(page, "map");
			await mapDrawn(page);
			await dbArea(page)
				.getByRole("button", { name: mobile ? "Zoom in" : "Zoom out" })
				.click();
			await page.waitForTimeout(1500);
			const before = JSON.stringify(await markersOn(page));
			await page.reload();
			await mapDrawn(page);
			const after = JSON.stringify(await markersOn(page));
			if (before !== after) {
				throw new Error(`The map moved: ${before}, then ${after}`);
			}
			await dbArea(page).getByRole("button", { name: "Show all" }).click();
			await page.waitForTimeout(1500);
			await mapDrawn(page);
		},
		fresh: true,
		name: "db-map",
	},
	{
		act: async (page) => {
			await openTrips(page, "map");
			await mapDrawn(page);
			await dbArea(page)
				.locator(`[aria-label="${KYOTO}"] > span`)
				.first()
				.click();
			await page.getByRole("button", { name: "Change place" }).waitFor();
		},
		fresh: true,
		name: "db-map-marker",
	},
	{
		// A row without a place gets one from the search and keeps it.
		act: async (page) => {
			await answerSearch(page);
			await openTrips(page, "map");
			await mapDrawn(page);
			const without = dbArea(page).getByRole("button", {
				name: "1 without a place",
			});
			await without.click();
			await page.getByRole("button", { name: "Set place" }).click();
			await searchPlace(page, "Zakopane");
			await page.locator("[data-place]").first().click();
			await saved(page);
			await expectInFile(page, tripPath(CABIN), "Zakopane");
			await page.reload();
			await mapDrawn(page);
			if ((await without.count()) > 0) {
				throw new Error("The row has no place after the reload");
			}
			await dbArea(page)
				.getByRole("button", { exact: true, name: "New" })
				.last()
				.click();
			await searchPlace(page, "Nyhavn Copenhagen");
		},
		fresh: true,
		name: "db-map-search",
	},
];
