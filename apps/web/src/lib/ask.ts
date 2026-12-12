"use client";

import {
	type AskSource,
	citedLine,
	citedSources,
	pickSources,
	supportingSources,
	systemPrompt,
} from "@ground/core/text/ask";
import { plainLines } from "@ground/core/text/search";
import { useSyncExternalStore } from "react";
import {
	type ChatMessage,
	type ChatModelSettings,
	markWorks,
	streamChat,
} from "@/lib/chat-model";
import { searchByMeaning } from "@/lib/semantic";
import { readText, type TreeNode, type Workspace } from "@/lib/workspace";

/**
 * Ask AI: chats about the notes, kept per workspace in this browser. Each question
 * picks its sources fresh, so answers follow the pages as they change.
 */

export type AskScope = "all" | "page";

export interface Turn {
	answer: string;
	error: string | null;
	id: string;
	question: string;
	scope: AskScope;
	sources: AskSource[];
}

export interface Chat {
	id: string;
	/** The first question. */
	title: string;
	turns: Turn[];
	updated: number;
}

const KEPT = 20;
const HISTORY_TURNS = 6;
const CITATIONS = /\s*\[\d{1,2}\]/g;

const storeKey = (workspace: Workspace) =>
	`ground:chats:${workspace.local ? workspace.label : "browser"}`;

export const loadChats = (workspace: Workspace): Chat[] => {
	try {
		const raw = JSON.parse(
			localStorage.getItem(storeKey(workspace)) ?? "[]"
		) as Chat[];
		return Array.isArray(raw) ? raw : [];
	} catch {
		return [];
	}
};

export const saveChat = (workspace: Workspace, chat: Chat): void => {
	if (chat.turns.length === 0) {
		return;
	}
	const others = loadChats(workspace).filter((old) => old.id !== chat.id);
	const next = [chat, ...others]
		.sort((a, b) => b.updated - a.updated)
		.slice(0, KEPT);
	try {
		localStorage.setItem(storeKey(workspace), JSON.stringify(next));
	} catch {
		// Storage full: the chat still shows until the app closes.
	}
};

export const newChat = (): Chat => ({
	id: crypto.randomUUID(),
	title: "",
	turns: [],
	updated: Date.now(),
});

const pagesOf = (nodes: readonly TreeNode[], out: TreeNode[] = []) => {
	for (const node of nodes) {
		if (node.kind === "page") {
			out.push(node);
		}
		pagesOf(node.children, out);
	}
	return out;
};

/** The sources for one question: every page, or only the open one. */
export const gatherSources = async (
	workspace: Workspace,
	tree: readonly TreeNode[],
	question: string,
	scope: AskScope,
	currentPath: string | null
): Promise<AskSource[]> => {
	const all = pagesOf(tree);
	const pages =
		scope === "page" ? all.filter((page) => page.path === currentPath) : all;
	const [docs, meaning] = await Promise.all([
		Promise.all(
			pages.map(async (page) => ({
				lines: plainLines(
					await readText(workspace.root, page.path).catch(() => "")
				),
				path: page.path,
				title: page.title,
			}))
		),
		scope === "page"
			? Promise.resolve(currentPath ? [currentPath] : [])
			: searchByMeaning(workspace, question, 6).then(
					(hits) => hits.map((hit) => hit.path),
					() => [] as string[]
				),
	]);
	return pickSources(docs, question, { meaning });
};

/** Earlier turns as chat messages, without their citation marks (those sources are gone). */
const history = (turns: readonly Turn[]): ChatMessage[] =>
	turns
		.filter((turn) => turn.answer && !turn.error)
		.slice(-HISTORY_TURNS)
		.flatMap((turn): ChatMessage[] => [
			{ content: turn.question, role: "user" },
			{ content: turn.answer.replace(CITATIONS, ""), role: "assistant" },
		]);

/** Streams the answer to the last turn of `turns`, calling `onUpdate` with it as it grows. */
export const answer = async (
	settings: ChatModelSettings,
	workspace: Workspace,
	tree: readonly TreeNode[],
	currentPath: string | null,
	earlier: readonly Turn[],
	turn: Turn,
	onUpdate: (turn: Turn) => void,
	signal: AbortSignal
): Promise<Turn> => {
	const sources = await gatherSources(
		workspace,
		tree,
		turn.question,
		turn.scope,
		currentPath
	);
	let text = "";
	let current: Turn = { ...turn, answer: "", error: null, sources };
	onUpdate(current);
	try {
		await streamChat(
			settings,
			systemPrompt(sources),
			[...history(earlier), { content: turn.question, role: "user" }],
			(piece) => {
				text += piece;
				current = { ...current, answer: text };
				onUpdate(current);
			},
			signal
		);
		markWorks();
	} catch (error) {
		if (signal.aborted) {
			return current;
		}
		current = {
			...current,
			error: error instanceof Error ? error.message : String(error),
		};
		onUpdate(current);
	}
	return current;
};

/** The sources an answer cites, in the order cited, each with the line that backs it. */
export const citedRows = (
	turn: Turn
): { line: string | null; source: AskSource }[] => {
	const cited = citedSources(turn.answer, turn.sources.length);
	if (cited.length === 0) {
		// No marks: show the pages the answer's words came from.
		return supportingSources(turn.answer, turn.sources).flatMap(
			({ line, n }) => {
				const source = turn.sources[n - 1];
				return source ? [{ line, source }] : [];
			}
		);
	}
	return cited.flatMap((n) => {
		const source = turn.sources[n - 1];
		return source ? [{ line: citedLine(turn.answer, source), source }] : [];
	});
};

/** Whether `matchMedia(query)` holds, following changes. */
export const useMedia = (query: string): boolean =>
	useSyncExternalStore(
		(listener) => {
			const list = window.matchMedia(query);
			list.addEventListener("change", listener);
			return () => list.removeEventListener("change", listener);
		},
		() => window.matchMedia(query).matches,
		() => false
	);
