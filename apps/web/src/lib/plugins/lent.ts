import type { PageRef } from "@ground/plugin-api/api";
import type { Permissions } from "@ground/plugin-api/permissions";
import { folderChanged } from "@/lib/folder-changes";
import { findPath } from "@/lib/page-rows";
import { createPage } from "@/lib/pages";
import { addedHosts } from "@/lib/plugins/addresses";
import { bodyFrom, splitPage, withBody } from "@/lib/plugins/body";
import type { Lent } from "@/lib/plugins/calls";
import { readData, writeData } from "@/lib/plugins/grants";
import { fetchForPlugin } from "@/lib/plugins/net";
import { indexPage } from "@/lib/semantic";
import {
	readText,
	type TreeNode,
	type Workspace,
	writeText,
} from "@/lib/workspace";

/** What the open window gives to plugins. Each is asked for when it is used. */
export interface PluginApp {
	ask: (
		question: string,
		system: string,
		signal: AbortSignal
	) => Promise<string>;
	currentPath: () => string | null;
	/** Saves what is being typed. */
	flush: () => Promise<void>;
	openPage: (path: string) => Promise<void>;
	tree: () => readonly TreeNode[];
	workspace: Workspace;
}

/** How long a new page is waited for, and how often it is looked for. */
const LISTED_MS = 5000;
const LOOK_MS = 50;

/** Pages are found by the exact path the sidebar has for them, so no other file can be named. */
const pageAt = (app: PluginApp, path: string): TreeNode => {
	const node = findPath(app.tree(), path)?.at(-1);
	if (node?.kind !== "page") {
		throw new Error(`There is no page at ${path}.`);
	}
	return node;
};

const readRaw = (app: PluginApp, path: string): Promise<string> =>
	readText(app.workspace.root, path).catch((cause: unknown) => {
		throw new Error(`The page at ${path} could not be read.`, { cause });
	});

const checkAddresses = (
	before: string,
	after: string,
	{ network }: Permissions
): void => {
	const added = addedHosts(before, after, network);
	if (added.length > 0) {
		throw new Error(
			`Adding addresses to a page needs the permission to connect to them: ${added.join(", ")}.`
		);
	}
};

/** Puts `text` in place of the page's body. Its front matter stays. */
const writeBody = async (
	app: PluginApp,
	path: string,
	text: string,
	permissions: Permissions,
	signal: AbortSignal
): Promise<void> => {
	const raw = await readRaw(app, path);
	const body = bodyFrom(text);
	checkAddresses(splitPage(raw).body, body, permissions);
	const file = withBody(raw, body);
	signal.throwIfAborted();
	await writeText(app.workspace.root, path, file);
	indexPage(app.workspace, path, file);
};

/** Waits for the sidebar to have a new page, so the plugin can use it next. */
const untilListed = async (
	app: PluginApp,
	path: string,
	signal: AbortSignal
): Promise<void> => {
	const end = Date.now() + LISTED_MS;
	while (
		!(signal.aborted || findPath(app.tree(), path)) &&
		Date.now() < end
	) {
		// biome-ignore lint/performance/noAwaitInLoops: one look after the other
		await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
	}
};

let writes: Promise<unknown> = Promise.resolve();

/** One write at a time, each after what is being typed is saved. */
const inTurn = <Result>(work: () => Promise<Result>): Promise<Result> => {
	const next = writes.then(work);
	writes = next.catch(() => undefined);
	return next;
};

type PageCalls = Pick<
	Lent,
	| "createPage"
	| "currentPage"
	| "listPages"
	| "openPage"
	| "readPage"
	| "writePage"
>;

const refOf = ({ path, title }: TreeNode): PageRef => ({ path, title });

const pagesIn = (nodes: readonly TreeNode[]): PageRef[] =>
	nodes.flatMap((node) => [
		...(node.kind === "page" ? [refOf(node)] : []),
		...pagesIn(node.children),
	]);

/** The open page, or null when nothing or something else is open. */
const currentPage = (app: PluginApp): PageRef | null => {
	const path = app.currentPath();
	const node = path ? findPath(app.tree(), path)?.at(-1) : null;
	return node?.kind === "page" ? refOf(node) : null;
};

export const lendPages = (
	app: PluginApp,
	permissions: Permissions,
	signal: AbortSignal
): PageCalls => ({
	createPage: async ({ parent, text, title }) => {
		const page = await inTurn(async () => {
			const above = parent === undefined ? null : pageAt(app, parent);
			checkAddresses("", `${title}\n${text}`, permissions);
			await app.flush();
			signal.throwIfAborted();
			const made = await createPage(app.workspace, above, title);
			if (text !== "") {
				await writeBody(app, made.path, text, permissions, signal);
			}
			folderChanged();
			return made;
		});
		await untilListed(app, page.path, signal);
		return page;
	},
	currentPage: () => currentPage(app),
	listPages: () => pagesIn(app.tree()),
	openPage: (path) => app.openPage(pageAt(app, path).path),
	readPage: async (path) => {
		const page = refOf(pageAt(app, path));
		await app.flush();
		const raw = await readRaw(app, path);
		return { ...page, text: splitPage(raw).body };
	},
	writePage: (path, text) =>
		inTurn(async () => {
			pageAt(app, path);
			await app.flush();
			await writeBody(app, path, text, permissions, signal);
			folderChanged();
		}),
});

/** What a plugin gets that is not about its commands and panels (host.ts). */
export const lendRest = (
	app: PluginApp,
	id: string,
	permissions: Permissions,
	signal: AbortSignal
): Pick<Lent, "ask" | "fetch" | "storageGet" | "storageSet"> => {
	let asking = false;
	return {
		ask: async (question, system) => {
			if (asking) {
				throw new Error("The last question is still being answered.");
			}
			asking = true;
			try {
				return await app.ask(question, system, signal);
			} finally {
				asking = false;
			}
		},
		fetch: (request) => fetchForPlugin(request, permissions.network, signal),
		storageGet: (key) => readData(app.workspace, id, key),
		storageSet: (key, value) => writeData(app.workspace, id, key, value),
	};
};
