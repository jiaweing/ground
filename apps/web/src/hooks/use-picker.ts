import { type KeyboardEvent, type RefObject, useState } from "react";
import { flushSync } from "react-dom";
import type { Note } from "@/hooks/use-memory";

/** A row that can be forgotten, by its value in the list. */
export interface Forgettable {
	forget: () => void;
	value: string;
}

/**
 * Counts how often a dialog has opened, as the key of what is in it. A sheet
 * that opens again while it still slides away keeps its content otherwise, with
 * the old text and the old recent rows.
 */
export const useOpening = (isOpen: boolean): number => {
	const [last, setLast] = useState({ count: 0, isOpen });
	if (last.isOpen !== isOpen) {
		setLast({ count: last.count + (isOpen ? 1 : 0), isOpen });
	}
	return last.count;
};

/** Ctrl or ⌘ + Z. */
export const isUndo = ({
	altKey,
	ctrlKey,
	key,
	metaKey,
	shiftKey,
}: KeyboardEvent): boolean =>
	(ctrlKey || metaKey) && !(altKey || shiftKey) && key.toLowerCase() === "z";

/**
 * The selected row of a list that remembers, and the keys that change what it
 * remembers: Delete forgets the selected row, Ctrl or ⌘ + Z brings back what
 * went last.
 */
export const usePicker = (
	searchRef: RefObject<HTMLInputElement | null>,
	note: Note | null
) => {
	const [selected, setSelected] = useState("");

	/**
	 * Runs `change`, then selects the row `value`. A list that loses its
	 * selected row goes back to its first one, so this has to come after it.
	 */
	const change = (run: () => void, value?: string) => {
		// A button in the row may go with it; the focus stays in the list.
		if (document.activeElement?.closest("[cmdk-item], [role='status']")) {
			searchRef.current?.focus();
		}
		flushSync(run);
		if (value !== undefined) {
			setSelected(value);
		}
	};

	/** Forgets the one of `rows` with this value, and selects its neighbour. */
	const remove = (rows: readonly Forgettable[], value: string) => {
		const at = rows.findIndex((each) => each.value === value);
		const row = rows[at];
		if (row) {
			change(row.forget, (rows[at + 1] ?? rows[at - 1])?.value);
		}
	};

	const undo = () => {
		if (note?.undo) {
			change(note.undo);
		}
	};

	/** `rows` is null while something is typed: then the keys edit the text. */
	const onKeyDown = (
		event: KeyboardEvent,
		rows: readonly Forgettable[] | null
	) => {
		if (!rows) {
			return;
		}
		if (event.key === "Delete" && !event.repeat) {
			event.preventDefault();
			remove(rows, selected);
		} else if (note?.undo && isUndo(event)) {
			event.preventDefault();
			undo();
		}
	};

	return { change, onKeyDown, remove, selected, setSelected, undo };
};
