import { describe, expect, test } from "bun:test";
import { mergePages } from "../src/merge";

const BASE =
	"---\nid: n8f3k2m9q1\nicon: 🌱\nstatus: open\n---\n# Trip\n\nBook the train\n\n- Pack\n";

describe("mergePages", () => {
	test("text typed here and text from another device are both kept", () => {
		const merged = mergePages(
			BASE,
			BASE.replace("Book the train", "Book the night train"),
			`${BASE}- Lock the door\n`
		);
		expect(merged).toBe(
			`${BASE.replace("Book the train", "Book the night train")}- Lock the door\n`
		);
	});

	test("each side's front matter changes are kept", () => {
		const merged = mergePages(
			BASE,
			BASE.replace("icon: 🌱", "icon: 🚆"),
			BASE.replace("status: open", "status: done\ntags: [travel]")
		);
		expect(merged).toBe(
			BASE.replace("icon: 🌱", "icon: 🚆").replace(
				"status: open",
				"status: done\ntags: [travel]"
			)
		);
	});

	test("an icon both changed stays as set here", () => {
		const merged = mergePages(
			BASE,
			BASE.replace("🌱", "🚆"),
			BASE.replace("🌱", "✈️")
		);
		expect(merged).toContain("icon: 🚆");
		expect(merged).not.toContain("✈️");
	});

	test("a property removed on one side stays removed", () => {
		const merged = mergePages(
			BASE,
			BASE.replace("Pack", "Pack bags"),
			BASE.replace("status: open\n", "")
		);
		expect(merged).toBe(
			BASE.replace("Pack", "Pack bags").replace("status: open\n", "")
		);
	});

	test("another way of writing the same Markdown is not a change", () => {
		const loose = "Trip\n====\n\n* one\n* two\n";
		const merged = mergePages(
			loose,
			"# Trip\n\n- one\n- two\n\nMore\n",
			loose.replace("one", "one more")
		);
		expect(merged).toBe("# Trip\n\n- one more\n- two\n\nMore\n");
	});

	test("front matter with a mistake in it is merged as text", () => {
		const broken = "---\nstatus: [open\n---\nOne\n\nTwo\n";
		const merged = mergePages(
			broken,
			broken.replace("One", "One more"),
			broken.replace("Two", "Two more")
		);
		expect(merged).toBe("---\nstatus: [open\n---\nOne more\n\nTwo more\n");
	});
});
