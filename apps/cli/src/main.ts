#!/usr/bin/env bun
import { text as readAll } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { Folder, type PageEntry, PageError } from "./folder";
import { serveStdio } from "./mcp";
import { runSync } from "./sync";
import { VERSION } from "./version";

const HELP = `ground ${VERSION}: read and write a Ground workspace from the terminal or an AI agent.

Usage: ground [--dir <folder>] <command>

Commands
  pages                     List every page
  read <page>               Print a page as Markdown
  search <query>            Find pages by title, then by text
  new <title> [--parent p]  Create a page; Markdown on stdin becomes its body
  write <page>              Replace a page's body with Markdown from stdin
  append <page> [text]      Add text (or Markdown from stdin) to the end of a page
  trash <page>              Move a page and its subpages to the trash
  mcp                       Run as an MCP server over stdio
  pair [code]               Pair with another device, then sync: shows a code, or takes the other's
  sync [--json]             Sync with the paired devices until stopped; --json is for programs
  unpair <device>           Stop syncing with a device

pair and sync take --new for a copy of a folder that syncs: it starts as a new device.

<page> is a path such as "Projects/Launch plan.md", or a title when only one page has it.
The workspace is --dir, else $GROUND_WORKSPACE, else the current folder.`;

const line = (page: PageEntry): string =>
	`${[...page.parents, page.title].join(" / ")}  (${page.path})`;

const readStdin = async (): Promise<string> =>
	process.stdin.isTTY ? "" : await readAll(process.stdin);

const need = (value: string | undefined, what: string): string => {
	if (!value) {
		throw new PageError(`Missing ${what}. Run "ground help".`);
	}
	return value;
};

const main = async (): Promise<void> => {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			dir: { short: "d", type: "string" },
			help: { short: "h", type: "boolean" },
			json: { type: "boolean" },
			new: { type: "boolean" },
			parent: { short: "p", type: "string" },
			version: { short: "v", type: "boolean" },
		},
	});
	const [command, ...rest] = positionals;
	if (values.version) {
		console.log(VERSION);
		return;
	}
	if (values.help || !command || command === "help") {
		console.log(HELP);
		return;
	}
	const root = values.dir ?? process.env.GROUND_WORKSPACE ?? process.cwd();
	const folder = new Folder(root);
	switch (command) {
		case "pages": {
			const pages = await folder.pages();
			console.log(pages.map(line).join("\n"));
			return;
		}
		case "read": {
			const page = await folder.read(need(rest[0], "a page"));
			process.stdout.write(page.body);
			return;
		}
		case "search": {
			const result = await folder.search(need(rest.join(" "), "a query"));
			for (const hit of result.pages) {
				console.log(line(hit));
			}
			for (const hit of result.content) {
				console.log(`${line(hit)}\n  ${hit.before}${hit.match}${hit.after}`);
			}
			return;
		}
		case "new": {
			const page = await folder.create(
				need(rest.join(" "), "a title"),
				await readStdin(),
				values.parent
			);
			console.log(page.path);
			return;
		}
		case "write": {
			const page = await folder.write(
				need(rest[0], "a page"),
				await readStdin()
			);
			console.log(page.path);
			return;
		}
		case "append": {
			const text = rest.slice(1).join(" ") || (await readStdin());
			const page = await folder.append(
				need(rest[0], "a page"),
				need(text, "text to add")
			);
			console.log(page.path);
			return;
		}
		case "trash": {
			const page = await folder.trash(need(rest[0], "a page"));
			console.log(page.path);
			return;
		}
		case "mcp":
			await serveStdio(folder);
			return;
		case "pair":
		case "sync":
		case "unpair":
			await runSync({
				asNew: values.new ?? false,
				command,
				json: values.json ?? false,
				root,
				value: rest.join(" ") || undefined,
			});
			return;
		default:
			throw new PageError(`Unknown command "${command}". Run "ground help".`);
	}
};

main().catch((error: unknown) => {
	if (
		error instanceof PageError ||
		(error instanceof Error && "code" in error)
	) {
		console.error(error.message);
		process.exit(1);
	}
	throw error;
});
