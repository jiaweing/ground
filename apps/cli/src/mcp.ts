import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { type Folder, type PageEntry, PageError } from "./folder";
import { VERSION } from "./version";

const text = (value: string) => ({
	content: [{ text: value, type: "text" as const }],
});

const failure = (error: unknown) => ({
	...text(error instanceof Error ? error.message : String(error)),
	isError: true,
});

/** Runs a tool, turning a missing page or a bad path into a tool error the model can read. */
const run =
	<Args>(handler: (args: Args) => Promise<string>) =>
	async (args: Args) => {
		try {
			return text(await handler(args));
		} catch (error) {
			if (error instanceof PageError) {
				return failure(error);
			}
			throw error;
		}
	};

const line = (page: PageEntry): string =>
	`${[...page.parents, page.title].join(" / ")}  (${page.path})`;

const PAGE =
	"A page path such as `Projects/Launch plan.md`, or a page title when only one page has it.";

/** An MCP server with tools to list, read, search, create, edit and trash the pages of one workspace. */
export const createServer = (folder: Folder): McpServer => {
	const server = new McpServer({ name: "ground", version: VERSION });

	server.registerTool(
		"list_pages",
		{
			description:
				"List every page in the Ground workspace as `Parent / Page  (path)`, in sidebar order.",
			title: "List pages",
		},
		run(async () => {
			const pages = await folder.pages();
			return pages.length === 0
				? "The workspace has no pages."
				: pages.map(line).join("\n");
		})
	);

	server.registerTool(
		"read_page",
		{
			description:
				"Read one page as Markdown, with its front matter properties.",
			inputSchema: { page: z.string().describe(PAGE) },
			title: "Read page",
		},
		run(async ({ page }: { page: string }) => {
			const content = await folder.read(page);
			const props = Object.keys(content.props).length
				? `Properties: ${JSON.stringify(content.props)}\n\n`
				: "";
			return `# ${content.title}\nPath: ${content.path}\n${props}\n${content.body}`;
		})
	);

	server.registerTool(
		"search_pages",
		{
			description:
				"Find pages whose title holds every word of the query, then pages whose text holds the exact query.",
			inputSchema: {
				limit: z.number().int().min(1).max(100).optional(),
				query: z.string().min(1),
			},
			title: "Search pages",
		},
		run(async ({ limit, query }: { limit?: number; query: string }) => {
			const result = await folder.search(query, limit);
			const lines = [
				...result.pages.map((hit) => `Title: ${line(hit)}`),
				...result.content.map(
					(hit) => `Text: ${line(hit)}\n  ${hit.before}${hit.match}${hit.after}`
				),
			];
			return lines.length === 0
				? `Nothing matches "${query}".`
				: lines.join("\n");
		})
	);

	server.registerTool(
		"create_page",
		{
			description:
				"Create a page with a title and an optional Markdown body, at the top or under a parent page.",
			inputSchema: {
				body: z.string().optional().describe("Markdown for the page body."),
				parent: z.string().optional().describe(PAGE),
				title: z.string(),
			},
			title: "Create page",
		},
		run(
			async ({
				body,
				parent,
				title,
			}: {
				body?: string;
				parent?: string;
				title: string;
			}) => {
				const page = await folder.create(title, body, parent);
				return `Created ${line(page)}`;
			}
		)
	);

	server.registerTool(
		"write_page",
		{
			description:
				"Replace a page's Markdown body. The page keeps its icon, id and properties. Read it first.",
			inputSchema: { body: z.string(), page: z.string().describe(PAGE) },
			title: "Replace page body",
		},
		run(async ({ body, page }: { body: string; page: string }) => {
			const written = await folder.write(page, body);
			return `Saved ${line(written)}`;
		})
	);

	server.registerTool(
		"append_to_page",
		{
			description: "Add Markdown to the end of a page.",
			inputSchema: { markdown: z.string(), page: z.string().describe(PAGE) },
			title: "Append to page",
		},
		run(async ({ markdown, page }: { markdown: string; page: string }) => {
			const written = await folder.append(page, markdown);
			return `Added to ${line(written)}`;
		})
	);

	server.registerTool(
		"trash_page",
		{
			description:
				"Move a page and its subpages into the workspace's `.trash` folder.",
			inputSchema: { page: z.string().describe(PAGE) },
			title: "Move page to trash",
		},
		run(async ({ page }: { page: string }) => {
			const trashed = await folder.trash(page);
			return `Moved to trash: ${line(trashed)}`;
		})
	);

	return server;
};

export const serveStdio = async (folder: Folder): Promise<void> => {
	await createServer(folder).connect(new StdioServerTransport());
};
