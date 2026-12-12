import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Folder, PageError } from "../src/folder";
import { createServer } from "../src/mcp";

let root: string;
let folder: Folder;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "ground-cli-"));
	folder = new Folder(root);
	await mkdir(join(root, "Projects"));
	await mkdir(join(root, ".obsidian"));
	await writeFile(join(root, ".obsidian", "Hidden.md"), "no");
	await writeFile(
		join(root, "Projects.md"),
		"---\nicon: 🚀\nstatus: active\n---\nAll projects.\n"
	);
	await writeFile(
		join(root, "Projects", "Launch plan.md"),
		"Ship the installer.\r\nThen the docs.\r\n"
	);
	await writeFile(join(root, "Inbox.md"), "Buy coffee\n");
});

afterEach(async () => {
	await rm(root, { force: true, recursive: true });
});

const text = (path: string) => readFile(join(root, ...path.split("/")), "utf8");

describe("Folder", () => {
	test("lists pages in sidebar order, children under their parent, hidden folders skipped", async () => {
		const pages = await folder.pages();
		expect(pages.map((page) => page.path)).toEqual([
			"Inbox.md",
			"Projects.md",
			"Projects/Launch plan.md",
		]);
		expect(pages[2]?.parents).toEqual(["Projects"]);
	});

	test("finds a page by path without .md, or by title", async () => {
		expect((await folder.find("Projects/Launch plan")).path).toBe(
			"Projects/Launch plan.md"
		);
		expect((await folder.find("launch plan")).path).toBe(
			"Projects/Launch plan.md"
		);
		await expect(folder.find("Nope")).rejects.toBeInstanceOf(PageError);
	});

	test("reads the body without front matter, with its properties", async () => {
		const page = await folder.read("Projects");
		expect(page.body).toBe("All projects.\n");
		expect(page.props).toEqual({ status: "active" });
	});

	test("write keeps front matter; CRLF files stay CRLF", async () => {
		await folder.write("Projects", "New text");
		expect(await text("Projects.md")).toBe(
			"---\nicon: 🚀\nstatus: active\n---\nNew text\n"
		);
		await folder.append("Launch plan", "- [ ] Tag v0.1.0");
		expect(await text("Projects/Launch plan.md")).toBe(
			"Ship the installer.\r\nThen the docs.\r\n\r\n- [ ] Tag v0.1.0\r\n"
		);
	});

	test("creates pages with a unique name, at the top or under a parent", async () => {
		const top = await folder.create("Inbox", "Second inbox");
		expect(top.path).toBe("Inbox 1.md");
		const child = await folder.create(
			"Retro: week 50",
			"Went well.",
			"Projects"
		);
		expect(child.parents).toEqual(["Projects"]);
		const file = await text(child.path);
		expect(file).toContain("created: ");
		expect(file).toContain("Went well.\n");
		expect((await folder.find("Retro: week 50")).path).toBe(child.path);
	});

	test("trash moves the page and its subpages into .trash", async () => {
		await folder.trash("Projects");
		expect((await folder.pages()).map((page) => page.path)).toEqual([
			"Inbox.md",
		]);
		expect(await text(".trash/Projects.md")).toContain("All projects.");
		expect(
			(await stat(join(root, ".trash", "Projects", "Launch plan.md"))).isFile()
		).toBe(true);
	});

	test("trash keeps an earlier trashed page with the same name", async () => {
		await folder.trash("Inbox");
		await writeFile(join(root, "Inbox.md"), "Second\n");
		await folder.trash("Inbox");
		expect(await text(".trash/Inbox.md")).toBe("Buy coffee\n");
		expect(await text(".trash/Inbox 1.md")).toBe("Second\n");
	});

	test("refuses paths outside the workspace or in hidden folders", async () => {
		await expect(folder.read("../secret.md")).rejects.toBeInstanceOf(PageError);
		await expect(folder.read(".obsidian/Hidden.md")).rejects.toBeInstanceOf(
			PageError
		);
		await expect(folder.create("x", "", "C:/Windows")).rejects.toBeInstanceOf(
			PageError
		);
	});

	test("searches titles, then text", async () => {
		const result = await folder.search("coffee");
		expect(result.content.map((hit) => hit.path)).toEqual(["Inbox.md"]);
		expect(
			(await folder.search("launch")).pages.map((hit) => hit.path)
		).toEqual(["Projects/Launch plan.md"]);
	});
});

describe("MCP server", () => {
	const connect = async () => {
		const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
		await createServer(folder).connect(serverSide);
		const client = new Client({ name: "test", version: "1" });
		await client.connect(clientSide);
		return client;
	};

	const textOf = (result: Awaited<ReturnType<Client["callTool"]>>) =>
		(result.content as { text: string }[])[0]?.text ?? "";

	test("lists the workspace tools", async () => {
		const client = await connect();
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name).sort()).toEqual([
			"append_to_page",
			"create_page",
			"list_pages",
			"read_page",
			"search_pages",
			"trash_page",
			"write_page",
		]);
	});

	test("reads, writes and reports a missing page as a tool error", async () => {
		const client = await connect();
		expect(
			textOf(await client.callTool({ arguments: {}, name: "list_pages" }))
		).toContain("Projects / Launch plan  (Projects/Launch plan.md)");
		await client.callTool({
			arguments: { body: "Done.", page: "Inbox" },
			name: "write_page",
		});
		expect(
			textOf(
				await client.callTool({
					arguments: { page: "Inbox" },
					name: "read_page",
				})
			)
		).toContain("Done.");
		const missing = await client.callTool({
			arguments: { page: "Nope" },
			name: "read_page",
		});
		expect(missing.isError).toBe(true);
		expect(textOf(missing)).toBe('No page called "Nope"');
	});
});
