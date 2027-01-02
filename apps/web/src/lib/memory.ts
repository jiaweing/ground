/**
 * What the user picked last and what they pinned, for every list that shows
 * it again (from the mobilecn picker parts). It is kept on this device.
 */

/** One remembered row. `text` is for what its id alone cannot name later on. */
export interface Kept {
	id: string;
	text?: string;
}

export interface List {
	/** The newest pin is last, so the others stay in their place. */
	pinned: Kept[];
	/** The newest is first. */
	recent: Kept[];
}

type Lists = Map<string, List>;

/** A plain list of ids from before, which goes into the list `name` once. */
interface Old {
	key: string;
	name: string;
	/** Other memories take the same list over too, so it is never dropped. */
	shared?: boolean;
}

interface Options {
	/** Where it is in the browser's storage. */
	key: string;
	/** Recent rows kept in each list. */
	most?: number;
	old?: readonly Old[];
}

export const NOTHING: List = { pinned: [], recent: [] };

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Broken text is as good as none. */
const parse = (text: string | null): unknown => {
	try {
		return JSON.parse(text ?? "null");
	} catch {
		return null;
	}
};

/** Takes the rows it understands, each id once. */
const readRows = (value: unknown): Kept[] => {
	const rows = new Map<string, Kept>();
	for (const one of Array.isArray(value) ? value : []) {
		if (isObject(one) && typeof one.id === "string" && !rows.has(one.id)) {
			rows.set(
				one.id,
				typeof one.text === "string"
					? { id: one.id, text: one.text }
					: { id: one.id }
			);
		}
	}
	return [...rows.values()];
};

const readLists = (text: string | null): Lists => {
	const lists: Lists = new Map();
	const all = parse(text);
	for (const [name, one] of Object.entries(isObject(all) ? all : {})) {
		if (isObject(one)) {
			lists.set(name, {
				pinned: readRows(one.pinned),
				recent: readRows(one.recent),
			});
		}
	}
	return lists;
};

const readOld = (text: string): Kept[] => {
	const all = parse(text);
	const ids = (Array.isArray(all) ? all : []).filter(
		(one): one is string => typeof one === "string" && one !== ""
	);
	return [...new Set(ids)].map((id) => ({ id }));
};

const isSame = (one: List, other: List | undefined): other is List =>
	JSON.stringify(one) === JSON.stringify(other);

const without = (rows: readonly Kept[], id: string): Kept[] =>
	rows.filter((row) => row.id !== id);

/** The browser's storage, where a closed one is as good as an empty one. */
const stored = (key: string): string | null => {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
};

/** Lists by name under one key. Lists of the same name share what they know. */
export const createMemory = ({ key, most = 20, old = [] }: Options) => {
	const listeners = new Set<() => void>();
	/**
	 * What a full or closed storage did not take, kept while the app is open.
	 * It counts until the storage no longer holds `over`.
	 */
	let held: { over: string | null; text: string } | null = null;
	let last: { lists: Lists; raw: string | null } = {
		lists: new Map(),
		raw: null,
	};

	const load = (): string | null => {
		const text = stored(key);
		if (held && held.over !== text) {
			held = null;
		}
		return held ? held.text : text;
	};

	const save = (lists: Lists) => {
		const text = JSON.stringify(Object.fromEntries(lists));
		try {
			localStorage.setItem(key, text);
			held = null;
			for (const before of old) {
				// `text` holds the list from before by now, see `takeOver`.
				if (!before.shared) {
					localStorage.removeItem(before.key);
				}
			}
		} catch {
			held = { over: stored(key), text };
		}
	};

	/** Copies the lists from before. Each is dropped once the copy is stored. */
	const takeOver = () => {
		if (held) {
			return;
		}
		const found = old.flatMap(({ key: from, name, shared = false }) => {
			// A shared list stays where it is, so it counts only the first time.
			const text = shared && last.lists.has(name) ? null : stored(from);
			return text === null ? [] : [{ name, shared, text }];
		});
		if (found.length === 0) {
			return;
		}
		const lists = readLists(stored(key));
		const due = found.filter(
			({ name, shared }) => !(shared && lists.has(name))
		);
		for (const { name, text } of due) {
			const list = lists.get(name) ?? NOTHING;
			const known = new Set(list.recent.map(({ id }) => id));
			const recent = [
				...list.recent,
				...readOld(text).filter(({ id }) => !known.has(id)),
			].slice(0, most);
			lists.set(name, { ...list, recent });
		}
		if (due.length > 0) {
			save(lists);
		}
	};

	const read = (): Lists => {
		takeOver();
		const raw = load();
		if (raw !== last.raw) {
			const lists = readLists(raw);
			// A list that stayed the same stays the same object, so React rests.
			for (const [name, list] of lists) {
				const known = last.lists.get(name);
				if (isSame(list, known)) {
					lists.set(name, known);
				}
			}
			last = { lists, raw };
		}
		return last.lists;
	};

	const change = (name: string, to: (list: List) => List) => {
		const lists = read();
		const list = lists.get(name) ?? NOTHING;
		const next = to(list);
		if (isSame(next, list)) {
			return;
		}
		save(new Map(lists).set(name, next));
		for (const listener of [...listeners]) {
			listener();
		}
	};

	return {
		/** Puts `row` first. */
		add: (name: string, row: Kept) =>
			change(name, (list) => ({
				...list,
				recent: [row, ...without(list.recent, row.id)].slice(0, most),
			})),
		/** Forgets everything recent; pins stay. */
		clear: (name: string) => change(name, (list) => ({ ...list, recent: [] })),
		listen: (listener: () => void): (() => void) => {
			listeners.add(listener);
			// Another tab. Without a key the whole storage was cleared.
			const onStorage = (event: StorageEvent) => {
				if (event.key === null || event.key === key) {
					listener();
				}
			};
			window.addEventListener("storage", onStorage);
			return () => {
				listeners.delete(listener);
				window.removeEventListener("storage", onStorage);
			};
		},
		listOf: (name: string): List => read().get(name) ?? NOTHING,
		/** Pins `row`, or takes its pin away. */
		pin: (name: string, row: Kept) =>
			change(name, (list) => ({
				...list,
				pinned: list.pinned.some(({ id }) => id === row.id)
					? without(list.pinned, row.id)
					: [...list.pinned, row],
			})),
		/** Brings back the recent rows `before`, under what was added since. */
		putBack: (name: string, before: readonly Kept[]) =>
			change(name, (list) => {
				const back = new Set(before.map(({ id }) => id));
				return {
					...list,
					recent: [
						...list.recent.filter(({ id }) => !back.has(id)),
						...before,
					].slice(0, most),
				};
			}),
		remove: (name: string, id: string) =>
			change(name, (list) => ({ ...list, recent: without(list.recent, id) })),
		/** Gives rows of these lists a new id, such as a page that moved. */
		rename: (names: readonly string[], idNow: (id: string) => string) => {
			const renamed = (rows: Kept[]): Kept[] =>
				readRows(rows.map((row) => ({ ...row, id: idNow(row.id) })));
			for (const name of names) {
				change(name, (list) => ({
					pinned: renamed(list.pinned),
					recent: renamed(list.recent),
				}));
			}
		},
	};
};

export type Memory = ReturnType<typeof createMemory>;
