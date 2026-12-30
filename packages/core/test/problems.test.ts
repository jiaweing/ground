import { describe, expect, test } from "bun:test";
import {
	addProblem,
	issueAddress,
	keptProblems,
	type Problem,
	problemFrom,
	problemText,
	reportText,
} from "../src/problems/problems";
import { framesOf, scrub } from "../src/problems/scrub";

const NOW = Date.UTC(2026, 11, 30);
const DAY = 24 * 60 * 60 * 1000;
const PRIVATE = /salary|talk|sam/i;
const ID = /^[2-9A-HJKMNP-TV-Z]{6}$/;

const place = (at = NOW) => ({
	at,
	build: "abc1234",
	device: "Chrome 143 on Windows, 1440 x 900",
	screen: "a page",
	steps: ["click Page actions"],
	version: "0.2.13",
});

const thrown = (message: string, stack = ""): Error => {
	const error = new Error(message);
	error.stack = stack;
	return error;
};

describe("scrub", () => {
	test("keeps what comes from the code", () => {
		for (const text of [
			"TypeError: Cannot read properties of undefined (reading 'map')",
			"TypeError: a.b is not a function",
			"RangeError: Maximum call stack size exceeded",
			"Error: The page can't close while it's saving",
		]) {
			expect(scrub(text)).toBe(text);
		}
	});

	test.each([
		`Unexpected token 'S', "Salary talk"... is not valid JSON`,
		`Unable to find the path for Slate node: {"type":"p","children":[{"text":"Salary talk"}]}`,
		`Cut off in "Salary talk`,
		"NotFound: C:\\Users\\Sam Lee\\Notes\\Salary talk.md (os error 2)",
		"NotFound: D:/Salary talk/a",
		"Denied: \\\\server\\Salary talk",
		"Denied: /Users/sam/Salary talk/Plan",
		"Denied: /home/sam/Salary talk",
		"NotFound: Plans/Salary talk.md",
		"Could not load https://example.com/Salary?name=talk",
		"Could not load blob:https://app.example.com/Salary-talk",
		"Mail to Salary.talk@example.com bounced",
		"Bad key sk-Salary0talk1Salary2talk3Salary4talk5",
		"\u201cSalary talk\u201d is taken",
	])("takes the private part out of %s", (text) => {
		const clean = scrub(text);
		expect(clean).not.toMatch(PRIVATE);
		expect(clean).toContain("[");
	});
});

describe("framesOf", () => {
	test("keeps our own scripts from every browser's stack", () => {
		const chrome = [
			"Error: Salary talk",
			"    at open (https://app.example.com/_next/static/chunks/0a-b~1.js:1:2345)",
			"    at https://app.example.com/_next/static/chunks/c2.js?dpl=1:7:8",
			"    at async chrome-extension://abc/content.js:1:1",
		].join("\n");
		expect(framesOf(chrome)).toEqual([
			"open (/_next/static/chunks/0a-b~1.js:1:2345)",
			"? (/_next/static/chunks/c2.js:7:8)",
		]);
		expect(
			framesOf("save@tauri://localhost/_next/static/chunks/a.js:3:4")
		).toEqual(["save (/_next/static/chunks/a.js:3:4)"]);
	});
});

describe("problems", () => {
	test("an error gets an id and loses its private text", () => {
		const problem = problemFrom(thrown('No page "Salary talk"'), place());
		expect(problem.id).toMatch(ID);
		expect(problem.message).toBe("Error: No page [text]");
		expect(problemFrom("Denied: /home/sam/x", place()).message).toBe(
			"Denied: [path]"
		);
		expect(problemFrom({ text: "Salary" }, place()).message).toBe(
			"Not an error: object"
		);
	});

	test("the same error in a row counts up, another one goes in front", () => {
		const first = problemFrom(thrown("One"), place());
		const again = problemFrom(thrown("One"), place(NOW + 10));
		const other = problemFrom(thrown("Two"), place(NOW + 20));
		let list: Problem[] = [];
		list = addProblem(list, first).problems;
		const second = addProblem(list, again);
		expect(second.kept.id).toBe(first.id);
		list = addProblem(second.problems, other).problems;
		expect(list.map(({ count, message }) => [message, count])).toEqual([
			["Error: Two", 1],
			["Error: One", 2],
		]);
	});

	test("problems go after 30 days, and 50 stay at most", () => {
		const old = problemFrom(thrown("Old"), place(NOW - 31 * DAY));
		const recent = problemFrom(thrown("Recent"), place(NOW - 29 * DAY));
		expect(keptProblems([recent, old], NOW)).toEqual([recent]);
		let list: Problem[] = [];
		for (let index = 0; index < 60; index += 1) {
			const problem = problemFrom(thrown(`Number ${index}`), place());
			list = addProblem(list, problem).problems;
		}
		expect(list).toHaveLength(50);
		expect(list[0]?.message).toBe("Error: Number 59");
	});

	test("a report has the version, the device and the last errors", () => {
		const problem = problemFrom(
			thrown("One", "at open (http://x/_next/a.js:1:2)"),
			place()
		);
		const report = reportText(place(), [problem]);
		expect(report).toContain("Version: Ground 0.2.13 (abc1234)");
		expect(report).toContain("Device: Chrome 143 on Windows");
		expect(report).toContain(problemText(problem));
		expect(problemText(problem)).toContain("  at open (/_next/a.js:1:2)");
		expect(reportText(place(), [])).toContain("No errors");
		const address = new URL(issueAddress(report, problem.id));
		expect(address.origin + address.pathname).toBe(
			"https://github.com/jiaweing/ground/issues/new"
		);
		expect(address.searchParams.get("body")).toContain(report);
		expect(address.searchParams.get("title")).toBe(`Error ${problem.id}: `);
	});
});
