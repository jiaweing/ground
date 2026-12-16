import { describe, expect, test } from "bun:test";
import {
	emptyNoteMeta,
	joinFrontMatter,
	type NoteMeta,
	parseFrontMatter,
	tagsOf,
} from "../src/files/front-matter";
import { writeFrontMatter } from "../src/files/front-matter-write";
import { splitFrontMatter } from "../src/files/note-text";

const meta = (patch: Partial<NoteMeta>): NoteMeta => ({
	...emptyNoteMeta(),
	...patch,
});

describe("splitFrontMatter", () => {
	test("splits YAML from the body", () => {
		expect(splitFrontMatter("---\nid: abcd1234\n---\n# Hi\n")).toEqual({
			body: "# Hi\n",
			yaml: "id: abcd1234\n",
		});
	});

	test("reads front matter with no body and no final newline", () => {
		expect(splitFrontMatter("---\na: 1\n---")).toEqual({
			body: "",
			yaml: "a: 1\n",
		});
		expect(splitFrontMatter("---\n---\n")).toEqual({ body: "", yaml: "" });
	});

	test("treats an unclosed or late block as body", () => {
		expect(splitFrontMatter("---\na: 1\n")).toEqual({
			body: "---\na: 1\n",
			yaml: null,
		});
		expect(splitFrontMatter("\n---\na: 1\n---\n")).toEqual({
			body: "\n---\na: 1\n---\n",
			yaml: null,
		});
	});

	test("joins YAML and body back", () => {
		expect(joinFrontMatter("id: abcd1234", "# Hi\n")).toBe(
			"---\nid: abcd1234\n---\n# Hi\n"
		);
		expect(joinFrontMatter(null, "# Hi\n")).toBe("# Hi\n");
	});
});

describe("parseFrontMatter", () => {
	test("reads the Ground keys", () => {
		const yaml = [
			"id: n8f3k2m9q1",
			'title: "Q: next?"',
			"icon: 🚀",
			"cover: attachments/cover.png",
			"cover-position: 0.25",
			"favorite: true",
			"template: false",
			"order: a0",
			"created: 2026-12-10T09:00:00+08:00",
			"",
		].join("\n");
		const { meta: read, props, valid } = parseFrontMatter(yaml);
		expect(valid).toBe(true);
		expect(props).toEqual({});
		expect(read).toEqual({
			cover: { kind: "image", offsetY: 0.25, src: "attachments/cover.png" },
			created: "2026-12-10T09:00:00+08:00",
			database: null,
			favorite: true,
			icon: "🚀",
			id: "n8f3k2m9q1",
			order: "a0",
			template: false,
			title: "Q: next?",
		});
	});

	test("keeps every other key as a property", () => {
		const { props } = parseFrontMatter(
			"tags: [work, plan]\nstatus: active\nrating: 4\nnested:\n  a: [1, 2]\naliases:\n"
		);
		expect(props).toEqual({
			aliases: null,
			nested: { a: [1, 2] },
			rating: 4,
			status: "active",
			tags: ["work", "plan"],
		});
	});

	test("reads a colour cover and keeps numeric scalars as written", () => {
		const { meta: read } = parseFrontMatter("cover: blue\norder: 10\n");
		expect(read.cover).toEqual({ color: "blue", kind: "color" });
		expect(read.order).toBe("10");
	});

	test("drops invalid Ground values", () => {
		const { meta: read } = parseFrontMatter(
			"id: '!!'\ncreated: yesterday\ncover: ../outside.png\nicon: ../../x.png\n"
		);
		expect(read.id).toBeNull();
		expect(read.created).toBeNull();
		expect(read.cover).toBeNull();
		expect(read.icon).toBeNull();
	});

	test("drops a cover or icon that is a URL or ends in a trimmed segment", () => {
		for (const value of ["https://h/a.png", "javascript:x", ".. /x.png"]) {
			const { meta: read } = parseFrontMatter(
				`cover: "${value}"\nicon: "${value}/i.png"\n`
			);
			expect(read.cover).toBeNull();
			expect(read.icon).toBeNull();
		}
	});

	test("marks YAML that is not a map as invalid and keeps it", () => {
		expect(parseFrontMatter("- a\n- b\n")).toMatchObject({
			source: "- a\n- b\n",
			valid: false,
		});
		expect(parseFrontMatter("a: [unclosed\n").valid).toBe(false);
	});

	test("marks a reference to nothing as invalid and keeps it", () => {
		expect(parseFrontMatter("title: *text\n")).toMatchObject({
			source: "title: *text\n",
			valid: false,
		});
	});

	test("reads empty YAML as no keys", () => {
		expect(parseFrontMatter("")).toEqual({
			meta: emptyNoteMeta(),
			props: {},
			source: "",
			valid: true,
		});
	});
});

describe("tagsOf", () => {
	test("reads lists and separated strings without #", () => {
		expect(tagsOf({ tags: ["#work", "plan", "work"] })).toEqual([
			"work",
			"plan",
		]);
		expect(tagsOf({ tags: "work, #plan  ideas" })).toEqual([
			"work",
			"plan",
			"ideas",
		]);
		expect(tagsOf({ tags: 4 })).toEqual([]);
		expect(tagsOf({})).toEqual([]);
	});
});

describe("writeFrontMatter", () => {
	test("writes fresh YAML in format order", () => {
		const yaml = writeFrontMatter(
			null,
			meta({
				cover: { kind: "image", offsetY: 0.5, src: "attachments/c.png" },
				favorite: true,
				id: "n8f3k2m9q1",
				title: "Q: next?",
			}),
			{ status: "active" }
		);
		expect(yaml).toBe(
			'id: n8f3k2m9q1\ntitle: "Q: next?"\ncover: attachments/c.png\nfavorite: true\nstatus: active\n'
		);
	});

	test("writes nothing for a note without keys", () => {
		expect(writeFrontMatter(null, emptyNoteMeta(), {})).toBeNull();
	});

	test("keeps unchanged YAML exactly, comments and quoting included", () => {
		const source =
			"# kept comment\nid: 'n8f3k2m9q1'\nstatus:   active # note\ntags:\n  - a\n  - b\n";
		const previous = parseFrontMatter(source);
		expect(writeFrontMatter(previous, previous.meta, previous.props)).toBe(
			source
		);
	});

	test("edits only the keys that changed", () => {
		const source = "id: n8f3k2m9q1\nstatus: active # note\ntags:\n  - a\n";
		const previous = parseFrontMatter(source);
		const yaml = writeFrontMatter(
			previous,
			{ ...previous.meta, favorite: true },
			{ ...previous.props, rating: 5, status: "done" }
		);
		expect(yaml).toBe(
			"favorite: true\nid: n8f3k2m9q1\nstatus: done\ntags:\n  - a\nrating: 5\n"
		);
	});

	test("removes keys that are gone", () => {
		const source = "id: n8f3k2m9q1\nstatus: active\ntags:\n  - a\n";
		const previous = parseFrontMatter(source);
		const yaml = writeFrontMatter(previous, previous.meta, { tags: ["a"] });
		expect(yaml).toBe("id: n8f3k2m9q1\ntags:\n  - a\n");
		expect(writeFrontMatter(previous, emptyNoteMeta(), {})).toBeNull();
	});

	test("leaves YAML that did not parse alone", () => {
		const previous = parseFrontMatter("a: [unclosed\n");
		expect(writeFrontMatter(previous, meta({ id: "n8f3k2m9q1" }), {})).toBe(
			"a: [unclosed\n"
		);
	});

	test("rewrites a flow map only when it changed", () => {
		const previous = parseFrontMatter("{status: active, rating: 4}\n");
		expect(writeFrontMatter(previous, previous.meta, previous.props)).toBe(
			"{status: active, rating: 4}\n"
		);
		expect(
			writeFrontMatter(previous, previous.meta, { rating: 4, status: "done" })
		).toBe("rating: 4\nstatus: done\n");
	});

	test("survives a round trip through parse", () => {
		const written = writeFrontMatter(
			null,
			meta({
				cover: { kind: "image", offsetY: 0.2, src: "attachments/c.png" },
				created: "2026-12-10T09:00:00+08:00",
				icon: "🚀",
				id: "n8f3k2m9q1",
				order: "a0V",
				template: true,
			}),
			{ count: 3, list: ["x", "y"], when: "2026-12-10" }
		);
		const read = parseFrontMatter(written);
		expect(read.meta).toEqual(
			meta({
				cover: { kind: "image", offsetY: 0.2, src: "attachments/c.png" },
				created: "2026-12-10T09:00:00+08:00",
				icon: "🚀",
				id: "n8f3k2m9q1",
				order: "a0V",
				template: true,
			})
		);
		expect(read.props).toEqual({
			count: 3,
			list: ["x", "y"],
			when: "2026-12-10",
		});
	});
});
