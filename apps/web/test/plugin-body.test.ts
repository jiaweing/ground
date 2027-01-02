import { expect, test } from "bun:test";
import { bodyFrom, splitPage, withBody } from "../src/lib/plugins/body";

const PAGE = "---\nid: one\n---\nOld text\n";
const YAML = "---\nid: two\n---\nText";

test("the front matter of a page stays", () => {
	expect(withBody(PAGE, bodyFrom("New"))).toBe("---\nid: one\n---\nNew\n");
	expect(withBody(PAGE.replaceAll("\n", "\r\n"), bodyFrom("New"))).toBe(
		"---\r\nid: one\r\n---\r\nNew\r\n"
	);
	expect(splitPage(`\uFEFF${PAGE}`).body).toBe("Old text\n");
});

test.each([
	YAML,
	YAML.replaceAll("\n", "\r\n"),
	YAML.replaceAll("\n", "\r"),
	YAML.replace("\n", "\r\r\n"),
	`\uFEFF${YAML}`,
	`\uFEFF\uFEFF${YAML}`,
])("%j cannot give a page front matter", (text) => {
	expect(() => withBody("Old text\n", bodyFrom(text))).toThrow(
		"cannot start with front matter"
	);
});
