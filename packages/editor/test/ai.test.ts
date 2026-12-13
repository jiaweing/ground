import { describe, expect, test } from "bun:test";
import {
	aiMessages,
	CURSOR,
	cleanReply,
	pageAround,
	pageWhole,
	promptMarkdown,
} from "../src/lib/ai";
import { matchesQuery } from "../src/lib/blocks";

describe("cleanReply", () => {
	test("drops a code fence around the whole reply", () => {
		expect(cleanReply("```markdown\n# Plan\n- one\n```")).toBe("# Plan\n- one");
		expect(cleanReply("```\nhello\n```\n")).toBe("hello");
	});

	test("keeps a code block inside the reply", () => {
		const reply = "Run this:\n\n```sh\nbun test\n```";
		expect(cleanReply(reply)).toBe(reply);
	});
});

describe("pageAround", () => {
	test("puts the cursor between the text before and after", () => {
		expect(pageAround("# Title\n", "\nLater")).toBe(
			`# Title\n\n${CURSOR}\n\nLater`
		);
		expect(pageAround("", "")).toBe(CURSOR);
	});

	test("keeps the end of a long start and the start of a long end", () => {
		const page = pageAround("a".repeat(20_000), "b".repeat(9000));
		expect(page.startsWith("…a")).toBe(true);
		expect(page.endsWith("b…")).toBe(true);
		expect(page.length).toBeLessThan(16_100);
	});

	test("pageWhole cuts a long page", () => {
		expect(pageWhole("short")).toBe("short");
		expect(pageWhole("x".repeat(30_000)).endsWith("…")).toBe(true);
	});
});

describe("aiMessages", () => {
	test("sends the page, the selection and the task", () => {
		const [first, ...rest] = aiMessages(
			{
				history: [],
				instruction: "Fix spelling",
				page: "Teh page",
				selection: "Teh",
			},
			'My "notes"'
		);
		expect(rest).toEqual([]);
		expect(first?.role).toBe("user");
		expect(first?.content).toContain(
			`<page title="My 'notes'">\nTeh page\n</page>`
		);
		expect(first?.content).toContain("<selection>\nTeh\n</selection>");
		expect(first?.content).toContain("Task: Fix spelling");
	});

	test("leaves the selection out when writing new text", () => {
		const [first] = aiMessages(
			{ history: [], instruction: "Go on", page: CURSOR, selection: null },
			"Page"
		);
		expect(first?.content).not.toContain("<selection>");
	});

	test("follows up with each earlier reply and the change asked for", () => {
		const messages = aiMessages(
			{
				history: [
					{ instruction: "Write a list", reply: "- a" },
					{ instruction: "Add b", reply: "- a\n- b" },
				],
				instruction: "Shorter",
				page: CURSOR,
				selection: null,
			},
			"Page"
		);
		expect(messages.map((message) => message.role)).toEqual([
			"user",
			"assistant",
			"user",
			"assistant",
			"user",
		]);
		expect(messages[0]?.content).toContain("Task: Write a list");
		expect(messages[1]?.content).toBe("- a");
		expect(messages[2]?.content).toContain("Change it: Add b");
		expect(messages[3]?.content).toBe("- a\n- b");
		expect(messages[4]?.content).toContain("Change it: Shorter");
	});
});

describe("matchesQuery", () => {
	const entry = { aliases: ["ai", "tldr"], label: "Summarize page" };

	test("matches the label, a word in it, or an alias", () => {
		expect(matchesQuery("", entry)).toBe(true);
		expect(matchesQuery("sum", entry)).toBe(true);
		expect(matchesQuery("page", entry)).toBe(true);
		expect(matchesQuery("tl", entry)).toBe(true);
		expect(matchesQuery("table", entry)).toBe(false);
	});
});

describe("promptMarkdown", () => {
	test("turns escaped edge spaces back into spaces and trims", () => {
		expect(promptMarkdown("Sam writes the&#x20;\n\n")).toBe("Sam writes the");
		expect(promptMarkdown("&#x20;a b")).toBe("a b");
	});
});
