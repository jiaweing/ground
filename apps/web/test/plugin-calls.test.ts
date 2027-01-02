import { describe, expect, test } from "bun:test";
import {
	NO_PERMISSIONS,
	type Permissions,
} from "@ground/plugin-api/permissions";
import { callNames, type Lent, runCall } from "../src/lib/plugins/calls";

/** Notes what a plugin got hold of. */
const lend = () => {
	const used: string[] = [];
	const lent = new Proxy({} as Lent, {
		get: (_, name) => () => {
			used.push(String(name));
			return null;
		},
	});
	return { lent, used };
};

/** Arguments that are right for every call, so only the permission can stop one. */
const ARGS = {
	address: "https://api.example.com/",
	html: "<p>Hi</p>",
	id: "one",
	key: "one",
	message: "Hi",
	name: "One",
	path: "Notes.md",
	question: "Why?",
	text: "Hi",
	title: "One",
	value: 1,
};
const ALL: Permissions = {
	ai: true,
	network: ["api.example.com"],
	read: true,
	write: true,
};

describe("without a permission", () => {
	const guarded = callNames().filter(({ needs }) => needs !== null);

	test("pages, the network and the AI model are all guarded", () => {
		expect(guarded.map(({ method }) => method).sort()).toEqual([
			"ai.ask",
			"net.fetch",
			"pages.create",
			"pages.current",
			"pages.list",
			"pages.read",
			"pages.write",
			"ui.openPage",
		]);
	});

	test.each(guarded)("$method is refused", async ({ method, needs }) => {
		const { lent, used } = lend();
		await expect(runCall(method, ARGS, NO_PERMISSIONS, lent)).rejects.toThrow(
			`needs the permission "${needs}"`
		);
		expect(used).toEqual([]);
	});

	test.each(guarded)(
		"$method is refused with every other one",
		async ({ method, needs }) => {
			const { lent, used } = lend();
			const others: Permissions = {
				ai: needs !== "ai",
				network: needs === "network" ? [] : ALL.network,
				read: needs !== "read",
				write: needs !== "write",
			};
			await expect(runCall(method, ARGS, others, lent)).rejects.toThrow(
				"needs the permission"
			);
			expect(used).toEqual([]);
		}
	);
});

test.each(callNames())("$method works when allowed", async ({ method }) => {
	const { lent, used } = lend();
	await runCall(method, ARGS, ALL, lent);
	expect(used).toHaveLength(1);
});

test.each(["files.read", "constructor", "__proto__", "toString", ""])(
	"there is no %p",
	async (method) => {
		const { lent, used } = lend();
		await expect(runCall(method, ARGS, ALL, lent)).rejects.toThrow(
			"Ground has no"
		);
		expect(used).toEqual([]);
	}
);

test.each([
	["pages.read", null],
	["pages.read", { path: ["Notes.md"] }],
	["pages.write", { path: "Notes.md", text: "x".repeat(2_000_001) }],
	["pages.create", { title: "One\nTwo" }],
	["net.fetch", { ...ARGS, method: "CONNECT" }],
	["panels.draw", { html: "x".repeat(1_000_001), id: "one" }],
	["commands.add", { id: "../one", name: "One" }],
	["commands.add", { id: "one", name: "One\u202Etwo" }],
	["panels.add", { id: "one", title: "One\u200Btwo" }],
	["storage.set", { key: "one", value: () => 1 }],
])("%s refuses arguments that are wrong", async (method, args) => {
	const { lent, used } = lend();
	await expect(runCall(method, args, ALL, lent)).rejects.toThrow();
	expect(used).toEqual([]);
});
