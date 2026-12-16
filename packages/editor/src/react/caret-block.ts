"use client";

import { KEYS, type TElement } from "platejs";
import {
	createPlatePlugin,
	type PlateEditor,
	useEditorComposing,
	useEditorReadOnly,
	useEditorSelector,
	useFocused,
} from "platejs/react";
import { useEffect, useSyncExternalStore } from "react";

/** What an empty block with the caret in it says. */
const HINTS: Record<string, string> = {
	[KEYS.p]: "Type / for commands",
	[KEYS.h1]: "Heading 1",
	[KEYS.h2]: "Heading 2",
	[KEYS.h3]: "Heading 3",
};

const HINT_CLASS =
	"before:pointer-events-none before:absolute before:text-muted-foreground/60 before:content-[attr(placeholder)]";

interface Caret {
	hint: string | null;
	/** The top-level block the caret is in. */
	id: string | null;
}

/**
 * Which block has the caret. Every block on the page listens, so this only
 * speaks up when the caret goes to another block, not at each key.
 */
class CaretBlock {
	private readonly listeners = new Set<() => void>();
	private now: Caret = { hint: null, id: null };

	readonly get = (): Caret => this.now;

	readonly listen = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	set(next: Caret): void {
		if (sameCaret(this.now, next)) {
			return;
		}
		this.now = next;
		for (const listener of [...this.listeners]) {
			listener();
		}
	}
}

const sameCaret = (left: Caret, right: Caret): boolean =>
	left.id === right.id && left.hint === right.hint;

const carets = new WeakMap<object, CaretBlock>();

const caretOf = (editor: object): CaretBlock => {
	let caret = carets.get(editor);
	if (!caret) {
		caret = new CaretBlock();
		carets.set(editor, caret);
	}
	return caret;
};

/** Whether the caret is in this top-level block. */
export const useCaretHere = (editor: PlateEditor, id: string): boolean => {
	const caret = caretOf(editor);
	return useSyncExternalStore(
		caret.listen,
		() => caret.get().id === id,
		() => false
	);
};

const useHint = (editor: object, id: unknown): string | null => {
	const caret = caretOf(editor);
	const read = () => {
		const now = caret.get();
		return now.id !== null && now.id === id ? now.hint : null;
	};
	return useSyncExternalStore(caret.listen, read, () => null);
};

const readCaret = (editor: PlateEditor, writing: boolean): Caret => {
	const at = editor.selection?.focus.path[0];
	const block = at === undefined ? undefined : editor.children[at];
	if (!block) {
		return { hint: null, id: null };
	}
	const hint = HINTS[block.type];
	const shows =
		writing &&
		hint !== undefined &&
		!editor.api.isExpanded() &&
		editor.api.isEmpty(block) &&
		// A page with nothing on it at all stays clean.
		!(editor.children.length === 1 && editor.api.isElementStateEmpty(block));
	return { hint: shows ? hint : null, id: block.id as string };
};

/** Shows a hint in the empty block with the caret, and tells blocks where the caret is. */
export const CaretBlockPlugin = createPlatePlugin({
	editOnly: true,
	inject: {
		isBlock: true,
		nodeProps: {
			transformProps: ({ editor, element }) => {
				const hint = useHint(editor, (element as TElement | undefined)?.id);
				return hint ? { className: HINT_CLASS, placeholder: hint } : undefined;
			},
		},
	},
	key: KEYS.blockPlaceholder,
	useHooks: ({ editor }) => {
		const composing = useEditorComposing();
		const focused = useFocused();
		const readOnly = useEditorReadOnly();
		const writing = focused && !composing && !readOnly;
		const caret = useEditorSelector(
			(current) => readCaret(current, writing),
			[writing],
			{ equalityFn: sameCaret }
		);
		useEffect(() => caretOf(editor).set(caret), [editor, caret]);
	},
});
