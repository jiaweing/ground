import type {
	FetchOptions,
	FetchReply,
	Json,
	PageRef,
	PageText,
	Settings,
} from "@ground/plugin-api/api";
import {
	HTML_LIMIT,
	PAGE_LIMIT,
	QUESTION_LIMIT,
	REQUEST_LIMIT,
} from "@ground/plugin-api/limits";
import { line } from "@ground/plugin-api/manifest";
import type { Permissions } from "@ground/plugin-api/permissions";
import { z } from "zod";

/**
 * Every call a plugin can make. This is where its permissions are kept: the
 * plugin's side is not trusted, so what is not in this list does not exist,
 * and what the user did not agree to is refused before anything happens.
 */

/** What the app lends to one plugin. */
export interface Lent {
	addCommand: (command: { id: string; name: string }) => void;
	addPanel: (panel: { id: string; title: string }) => void;
	ask: (question: string, system: string) => Promise<string>;
	createPage: (page: {
		parent?: string;
		text: string;
		title: string;
	}) => Promise<PageRef>;
	currentPage: () => PageRef | null;
	drawPanel: (panel: { html: string; id: string }) => void;
	fetch: (request: FetchOptions & { address: string }) => Promise<FetchReply>;
	listPages: () => PageRef[];
	openPage: (path: string) => Promise<void>;
	openPanel: (id: string) => void;
	readPage: (path: string) => Promise<PageText>;
	settings: () => Settings;
	storageGet: (key: string) => Json;
	storageSet: (key: string, value: Json | undefined) => void;
	toast: (message: string) => void;
	writePage: (path: string, text: string) => Promise<void>;
}

interface Call {
	needs: keyof Permissions | null;
	run: (args: unknown, lent: Lent) => unknown;
}

const call = <Args>(
	needs: keyof Permissions | null,
	args: z.ZodType<Args>,
	run: (args: Args, lent: Lent) => unknown
): Call => ({
	needs,
	run: (raw, lent) => {
		const read = args.safeParse(raw);
		if (!read.success) {
			const [issue] = read.error.issues;
			throw new Error(
				`${issue?.path.join(".") || "The call"}: ${issue?.message ?? "is not valid"}`
			);
		}
		return run(read.data, lent);
	},
});

const nothing = z.unknown();
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,49}$/);
const key = z.string().min(1).max(100);
const label = line(60);
const path = z.string().min(1).max(1000);
const text = z.string().max(PAGE_LIMIT);
/** The browser itself refuses the ones a page may not set, such as Cookie and Host. */
const headers = z.record(z.string().max(100), z.string().max(8000));

const CALLS = new Map<string, Call>([
	[
		"ai.ask",
		call(
			"ai",
			z
				.object({
					question: z.string().min(1).max(QUESTION_LIMIT),
					system: z.string().max(QUESTION_LIMIT).default(""),
				})
				.refine(
					({ question, system }) =>
						question.length + system.length <= QUESTION_LIMIT,
					"is too long"
				),
			({ question, system }, lent) => lent.ask(question, system)
		),
	],
	[
		"commands.add",
		call(null, z.object({ id, name: label }), (command, lent) =>
			lent.addCommand(command)
		),
	],
	[
		"net.fetch",
		call(
			"network",
			z.object({
				address: z.string().max(8000),
				body: z.string().max(REQUEST_LIMIT).optional(),
				headers: headers.optional(),
				method: z
					.enum(["DELETE", "GET", "HEAD", "PATCH", "POST", "PUT"])
					.optional(),
			}),
			(request, lent) => lent.fetch(request)
		),
	],
	[
		"pages.create",
		call(
			"write",
			z.object({
				parent: path.optional(),
				text: text.default(""),
				title: z
					.string()
					.trim()
					.min(1)
					.max(200)
					.regex(/^[^\p{Cc}]+$/u),
			}),
			(page, lent) => lent.createPage(page)
		),
	],
	["pages.current", call("read", nothing, (_, lent) => lent.currentPage())],
	["pages.list", call("read", nothing, (_, lent) => lent.listPages())],
	[
		"pages.read",
		call("read", z.object({ path }), (page, lent) => lent.readPage(page.path)),
	],
	[
		"pages.write",
		call("write", z.object({ path, text }), (page, lent) =>
			lent.writePage(page.path, page.text)
		),
	],
	[
		"panels.add",
		call(null, z.object({ id, title: label }), (panel, lent) =>
			lent.addPanel(panel)
		),
	],
	[
		"panels.draw",
		call(
			null,
			z.object({ html: z.string().max(HTML_LIMIT), id }),
			(panel, lent) => lent.drawPanel(panel)
		),
	],
	[
		"panels.open",
		call(null, z.object({ id }), (panel, lent) => lent.openPanel(panel.id)),
	],
	["settings.get", call(null, nothing, (_, lent) => lent.settings())],
	[
		"storage.get",
		call(null, z.object({ key }), (item, lent) => lent.storageGet(item.key)),
	],
	[
		"storage.remove",
		call(null, z.object({ key }), (item, lent) =>
			lent.storageSet(item.key, undefined)
		),
	],
	[
		"storage.set",
		call(null, z.object({ key, value: z.json() }), (item, lent) =>
			lent.storageSet(item.key, item.value)
		),
	],
	[
		"ui.openPage",
		call("read", z.object({ path }), (page, lent) => lent.openPage(page.path)),
	],
	[
		"ui.toast",
		call(
			null,
			z.object({ message: z.string().min(1).max(300) }),
			(item, lent) => lent.toast(item.message)
		),
	],
]);

const has = (permissions: Permissions, needed: keyof Permissions): boolean =>
	needed === "network"
		? permissions.network.length > 0
		: permissions[needed] === true;

/** Does what a plugin asks for, or throws an error that the plugin gets to read. */
export const runCall = async (
	method: string,
	args: unknown,
	permissions: Permissions,
	lent: Lent
): Promise<unknown> => {
	const found = CALLS.get(method);
	if (!found) {
		throw new Error(`Ground has no ${method}.`);
	}
	if (found.needs && !has(permissions, found.needs)) {
		throw new Error(
			`${method} needs the permission "${found.needs}" in manifest.json.`
		);
	}
	return await found.run(args, lent);
};

/** All the calls there are, for the test that each one is guarded. */
export const callNames = (): { method: string; needs: Call["needs"] }[] =>
	[...CALLS].map(([method, { needs }]) => ({ method, needs }));
