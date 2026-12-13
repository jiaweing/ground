"use client";

import type { PageValue } from "@ground/core/model/content";
import { AI_SYSTEM, aiMessages, type EditorAI } from "@ground/editor/lib/ai";
import type { EditorValue } from "@ground/editor/react/ground-editor";
import { markdownToValue, valueToMarkdown } from "@ground/markdown/markdown";
import {
	type ChatModelSettings,
	markWorks,
	streamChat,
} from "@/lib/chat-model";

/** AI writing in the page editor, through the chat model the user set. */
export const editorAI = (
	settings: ChatModelSettings,
	title: () => string
): EditorAI => ({
	stream: async (request, onText, signal) => {
		const reply = await streamChat(
			settings,
			AI_SYSTEM,
			aiMessages(request, title()),
			onText,
			signal
		);
		markWorks();
		return reply;
	},
	toBlocks: (markdown) => markdownToValue(markdown) as EditorValue,
	toMarkdown: (value) => valueToMarkdown(value as PageValue),
});
