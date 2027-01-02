import { type Found, find, type Words } from "@/lib/find";
import type { Memory } from "@/lib/memory";

/** What a list that remembers shows (from the mobilecn picker parts). */

/** More recent rows than this push the rest too far down. */
const RECENT_SHOWN = 5;

interface Known<T> {
	all: readonly T[];
	idOf: (one: T) => string;
	pinned?: readonly string[];
	/** The ids, the newest first. */
	recent?: readonly string[];
}

/**
 * The rows with no search: recent ones, pinned ones, then the rest. Each row
 * shows once, a pinned one under the pins, and what is gone by now is left out.
 */
export const topOf = <T>(
	{ all, idOf, pinned = [], recent = [] }: Known<T>,
	most = RECENT_SHOWN
): { pinned: T[]; recent: T[]; rest: T[] } => {
	const byId = new Map(all.map((one) => [idOf(one), one]));
	const taken = new Set<string>();
	const take = (ids: readonly string[], limit: number): T[] => {
		const rows: T[] = [];
		for (const id of ids) {
			const one = byId.get(id);
			if (rows.length < limit && one !== undefined && !taken.has(id)) {
				taken.add(id);
				rows.push(one);
			}
		}
		return rows;
	};
	const onTop = {
		pinned: take(pinned, Number.POSITIVE_INFINITY),
		recent: take(recent, most),
	};
	return { ...onTop, rest: all.filter((one) => !taken.has(idOf(one))) };
};

/** The hits for `text`, the best first. Of equal hits the one used last wins. */
export const search = <T>(
	{ all, idOf, recent = [] }: Known<T>,
	text: string,
	wordsOf: (one: T) => Words,
	tie: (a: T, b: T) => number = () => 0
): Found<T>[] => {
	const places = new Map(recent.map((id, at) => [id, at]));
	const placeOf = (one: T) => places.get(idOf(one)) ?? recent.length;
	return find(
		all,
		text,
		wordsOf,
		(a, b) => placeOf(a) - placeOf(b) || tie(a, b)
	);
};

/**
 * Takes one row out of recent, or all of them without an `id`. Returns what
 * brings them back in the same order.
 */
export const forgetRecent = (
	memory: Memory,
	name: string,
	id?: string
): (() => void) => {
	const { recent } = memory.listOf(name);
	if (id === undefined) {
		memory.clear(name);
	} else {
		memory.remove(name, id);
	}
	return () => memory.putBack(name, recent);
};
