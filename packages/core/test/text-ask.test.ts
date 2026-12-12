import { describe, expect, test } from "bun:test";
import {
	type AskDoc,
	citedLine,
	citedSources,
	keywords,
	parseAnswer,
	pickSources,
	supportingSources,
	systemPrompt,
} from "../src/text/ask";

const docs: AskDoc[] = [
	{
		lines: ["Flights booked for 3 March", "Hotel in Kyoto near the station"],
		path: "Trip plan.md",
		title: "Trip plan",
	},
	{
		lines: ["Buy oat milk", "Call the bank"],
		path: "Inbox.md",
		title: "Inbox",
	},
	{
		lines: ["Budget for the Kyoto trip is 2,000"],
		path: "Money/Budget.md",
		title: "Budget",
	},
];

describe("keywords", () => {
	test("drops stop words, short words and repeats", () => {
		expect(keywords("What is the hotel in Kyoto, the HOTEL?")).toEqual([
			"hotel",
			"kyoto",
		]);
	});
});

describe("pickSources", () => {
	test("ranks word matches, numbers from 1 and skips pages with no match", () => {
		const sources = pickSources(docs, "Which hotel in Kyoto?");
		expect(sources.map((source) => [source.n, source.path])).toEqual([
			[1, "Trip plan.md"],
			[2, "Money/Budget.md"],
		]);
	});

	test("adds pages found by meaning after the two best word matches", () => {
		const sources = pickSources(docs, "Kyoto hotel", {
			meaning: ["Inbox.md", "Trip plan.md"],
		});
		expect(sources.map((source) => source.path)).toEqual([
			"Trip plan.md",
			"Money/Budget.md",
			"Inbox.md",
		]);
	});

	test("cuts long pages down to the lines around the words", () => {
		const long: AskDoc = {
			lines: [
				...Array.from({ length: 50 }, (_, i) => `filler line ${i}`),
				"the passport is in the drawer",
				...Array.from({ length: 50 }, (_, i) => `more filler ${i}`),
			],
			path: "Long.md",
			title: "Long",
		};
		const [source] = pickSources([long], "where is the passport", {
			budget: 200,
		});
		expect(source?.lines).toContain("the passport is in the drawer");
		expect(source?.lines.length).toBe(5);
	});
});

describe("systemPrompt", () => {
	test("lists the sources with their numbers", () => {
		const prompt = systemPrompt(pickSources(docs, "Kyoto hotel"));
		expect(prompt).toContain('<source n="1" title="Trip plan">');
		expect(prompt).toContain("Hotel in Kyoto near the station");
	});

	test("says when nothing matched", () => {
		expect(systemPrompt([])).toContain("No notes matched");
	});
});

describe("parseAnswer", () => {
	test("splits citations of real sources and keeps other brackets as text", () => {
		expect(parseAnswer("Hotel near the station [1][2]. See [9].", 2)).toEqual([
			{ kind: "text", text: "Hotel near the station " },
			{ kind: "cite", n: 1 },
			{ kind: "cite", n: 2 },
			{ kind: "text", text: ". See [9]." },
		]);
	});

	test("lists cited sources once, in order", () => {
		expect(citedSources("a [2] b [1] c [2]", 3)).toEqual([2, 1]);
	});
});

describe("citedLine", () => {
	test("picks the line that shares the most words with the cited sentence", () => {
		const [source] = pickSources(docs, "Kyoto hotel");
		if (!source) {
			throw new Error("no source");
		}
		expect(citedLine("You stay at a hotel near the station [1].", source)).toBe(
			"Hotel in Kyoto near the station"
		);
	});
});

describe("supportingSources", () => {
	const sources = pickSources(docs, "kyoto trip hotel budget");
	test("an answer with no marks finds the pages its words came from", () => {
		const found = supportingSources(
			"Your hotel in Kyoto is near the station, and the budget for the trip is 2,000.",
			sources
		);
		const titles = found.map((hit) => sources[hit.n - 1]?.title).sort();
		expect(titles).toEqual(["Budget", "Trip plan"]);
		const trip = found.find((hit) => sources[hit.n - 1]?.title === "Trip plan");
		expect(trip?.line).toBe("Hotel in Kyoto near the station");
	});
	test("one shared word is not enough", () => {
		expect(supportingSources("Kyoto is lovely.", sources)).toEqual([]);
	});
});
