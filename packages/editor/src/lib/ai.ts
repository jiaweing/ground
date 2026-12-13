import type { Value } from "platejs";

/**
 * AI writing in the page editor (docs/design/app-ui.md, AI writing). The editor
 * owns the menus and where the text goes; the app supplies the model and the
 * Markdown conversion through `EditorAI`, so this package never talks to a
 * provider.
 */

/** One request to the model. */
export interface AIRequest {
	/** Earlier rounds of this request, oldest first, when the person asked for changes. */
	history: readonly { instruction: string; reply: string }[];
	/** What to do, in plain words. */
	instruction: string;
	/** The page as Markdown. `CURSOR` marks where new text goes, when there is a spot. */
	page: string;
	/** The selected text as Markdown, for an edit; null when writing new text. */
	selection: string | null;
}

/** What the app gives the editor to write with. */
export interface EditorAI {
	/** Streams the reply as Markdown; `onText` gets each new piece. Resolves with the whole reply. */
	stream: (
		request: AIRequest,
		onText: (piece: string) => void,
		signal: AbortSignal
	) => Promise<string>;
	toBlocks: (markdown: string) => Value;
	toMarkdown: (value: Value) => string;
}

/** Marks where new text goes in `AIRequest.page`. */
export const CURSOR = "<cursor/>";

export interface AIAction {
	aliases: readonly string[];
	id: string;
	instruction: string;
	label: string;
}

/** Actions that write new text at the cursor: the slash menu's AI group. */
export const WRITE_ACTIONS: readonly AIAction[] = [
	{
		aliases: ["ai", "write", "more"],
		id: "continue",
		instruction:
			"Continue writing the page from the cursor. Match its tone, language and format, and do not repeat what is already there.",
		label: "Continue writing",
	},
	{
		aliases: ["ai", "summary", "tldr"],
		id: "summarize",
		instruction:
			"Summarize the whole page in a few short bullet points: the key facts, decisions and open questions.",
		label: "Summarize page",
	},
	{
		aliases: ["ai", "todo", "tasks"],
		id: "todos",
		instruction:
			"List the action items in the page as a to-do list (`- [ ] item`), one per line. Only tasks the page states or clearly implies.",
		label: "Find action items",
	},
	{
		aliases: ["ai", "ideas"],
		id: "brainstorm",
		instruction:
			"Brainstorm ideas that fit the page's topic as a bulleted list of short, concrete items.",
		label: "Brainstorm ideas",
	},
];

/** Actions on selected text. */
export const EDIT_ACTIONS: readonly AIAction[] = [
	{
		aliases: [],
		id: "improve",
		instruction:
			"Rewrite the selected text so it reads more clearly. Keep its meaning, language and format.",
		label: "Improve writing",
	},
	{
		aliases: [],
		id: "fix",
		instruction:
			"Fix spelling, grammar and punctuation in the selected text. Change nothing else.",
		label: "Fix spelling and grammar",
	},
	{
		aliases: [],
		id: "shorter",
		instruction:
			"Rewrite the selected text to about half its length. Keep the key points.",
		label: "Make shorter",
	},
	{
		aliases: [],
		id: "longer",
		instruction:
			"Expand the selected text with more detail and examples, in the same tone.",
		label: "Make longer",
	},
	{
		aliases: [],
		id: "simplify",
		instruction:
			"Rewrite the selected text in plain, simple words a newcomer would follow.",
		label: "Simplify",
	},
	{
		aliases: [],
		id: "translate",
		instruction:
			"Translate the selected text to English. If it is already English, translate it to Chinese.",
		label: "Translate",
	},
];

export const AI_SYSTEM = [
	"You write inside a page of Ground, a Markdown notes app.",
	`The page is in <page>. ${CURSOR} marks where your text will go. Selected text, when there is some, is in <selection>, and your text replaces it.`,
	"Reply with only the Markdown to put in the page: no preface, no notes about what you did, no code fence around the reply.",
	"Write in the language of the page or the selection unless told otherwise. Use the page's Markdown: headings, lists, `- [ ]` to-dos, tables.",
].join("\n");

const tagged = (tag: string, body: string, attrs = ""): string =>
	`<${tag}${attrs}>\n${body}\n</${tag}>`;

/** The messages for a request: the page and task first, then each change asked for. */
export const aiMessages = (
	request: AIRequest,
	title: string
): { content: string; role: "assistant" | "user" }[] => {
	const [first, ...later] = [
		...request.history.map((round) => round.instruction),
		request.instruction,
	];
	const context = [
		tagged("page", request.page, ` title="${title.replaceAll('"', "'")}"`),
		request.selection === null ? "" : tagged("selection", request.selection),
		`Task: ${first ?? ""}`,
	]
		.filter(Boolean)
		.join("\n\n");
	const messages: { content: string; role: "assistant" | "user" }[] = [
		{ content: context, role: "user" },
	];
	later.forEach((instruction, index) => {
		messages.push(
			{ content: request.history[index]?.reply ?? "", role: "assistant" },
			{
				content: `Change it: ${instruction}\nReply with the whole new text.`,
				role: "user",
			}
		);
	});
	return messages;
};

const FENCED = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/;

/** The reply without a code fence around all of it, which some models add. */
export const cleanReply = (reply: string): string => {
	const trimmed = reply.trim();
	const fenced = FENCED.exec(trimmed);
	return (fenced?.[1] ?? trimmed).trim();
};

/** Markdown for the prompt: the serializer's escaped edge spaces (`&#x20;`) back to spaces, trimmed. */
export const promptMarkdown = (markdown: string): string =>
	markdown.replaceAll("&#x20;", " ").trim();

const BEFORE_LIMIT = 12_000;
const AFTER_LIMIT = 4000;

/** The page for an edit request: no cursor, cut to what a model reads well. */
export const pageWhole = (page: string): string =>
	page.length > BEFORE_LIMIT + AFTER_LIMIT
		? `${page.slice(0, BEFORE_LIMIT + AFTER_LIMIT)}…`
		: page;

/** The page around the cursor, cut to what a model reads well: more before the cursor than after. */
export const pageAround = (before: string, after: string): string => {
	const head =
		before.length > BEFORE_LIMIT
			? `…${before.slice(before.length - BEFORE_LIMIT)}`
			: before;
	const tail =
		after.length > AFTER_LIMIT ? `${after.slice(0, AFTER_LIMIT)}…` : after;
	return [head.trimEnd(), CURSOR, tail.trimStart()]
		.filter(Boolean)
		.join("\n\n");
};
