import { useMemo, useState, useSyncExternalStore } from "react";
import { type Memory, NOTHING } from "@/lib/memory";
import { forgetRecent } from "@/lib/picker-rules";

/**
 * What the list `name` remembers. A recent row stays where it is while the
 * list is open, so use this in what mounts on opening.
 */
export const useMemory = (memory: Memory, name: string) => {
	const list = useSyncExternalStore(
		memory.listen,
		() => memory.listOf(name),
		() => NOTHING
	);
	const [first] = useState(list.recent);
	// The same lists until something changes, so a search is not run again.
	return useMemo(() => {
		const now = new Map(list.recent.map((row) => [row.id, row]));
		const rows = first.flatMap(({ id }) => now.get(id) ?? []);
		return {
			pinned: list.pinned.map(({ id }) => id),
			recent: rows.map(({ id }) => id),
			/** The recent rows with their text. */
			rows,
		};
	}, [first, list]);
};

/** What the line under a list says, and what its Undo button does. */
export interface Note {
	text: string;
	undo: (() => void) | null;
}

/** Forgets recent rows, with a note that can bring the last ones back. */
export const useForget = (memory: Memory) => {
	const [note, setNote] = useState<Note | null>(null);
	return {
		/** Forgets one row, or all of them without an `id`. */
		forget: (name: string, text: string, id?: string) => {
			const putBack = forgetRecent(memory, name, id);
			setNote({
				text,
				undo: () => {
					putBack();
					setNote({ text: "Put back", undo: null });
				},
			});
		},
		note,
	};
};
