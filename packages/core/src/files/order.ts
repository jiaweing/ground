import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

/**
 * Sibling order (docs/format.md, `order`): pages with a key come first, by
 * key in code-unit order, then pages without one. 0 when neither has a key
 * or both have the same key, so the caller falls back to the title.
 */
export const compareOrder = (
	left: string | null,
	right: string | null
): number => {
	if (left === right) {
		return 0;
	}
	if (left === null) {
		return 1;
	}
	if (right === null) {
		return -1;
	}
	return left < right ? -1 : 1;
};

export interface Placement {
	/** The moved page's new key. */
	key: string;
	/** Siblings that need a key too, by their index in the list given. */
	siblings: { index: number; key: string }[];
}

/** Fresh keys for every sibling, with the moved page at `index`. */
const rekeyAll = (count: number, index: number): Placement => {
	const keys = generateNKeysBetween(null, null, count + 1);
	return {
		key: keys[index] ?? "",
		siblings: Array.from({ length: count }, (_, at) => ({
			index: at,
			key: keys[at < index ? at : at + 1] ?? "",
		})),
	};
};

/**
 * Keys for a page dropped at `index` among its new siblings, given their
 * keys in the order the tree shows them (the moved page left out). Writes as
 * few keys as it can: only the moved page when it lands among keyed
 * siblings; otherwise the unkeyed siblings before it get keys as well, so
 * they keep their place. Hand-written keys that are not fractional indexes,
 * or keys out of order, are all replaced.
 */
export const placeAt = (
	keys: readonly (string | null)[],
	index: number
): Placement => {
	const at = Math.max(0, Math.min(index, keys.length));
	const firstUnkeyed = keys.indexOf(null);
	const keyed = firstUnkeyed === -1 ? keys.length : firstUnkeyed;
	try {
		if (at <= keyed) {
			const before = at > 0 ? (keys[at - 1] ?? null) : null;
			const after = at < keyed ? (keys[at] ?? null) : null;
			return { key: generateKeyBetween(before, after), siblings: [] };
		}
		const last = keyed > 0 ? (keys[keyed - 1] ?? null) : null;
		const fresh = generateNKeysBetween(last, null, at - keyed + 1);
		return {
			key: fresh.at(-1) ?? "",
			siblings: fresh
				.slice(0, -1)
				.map((key, offset) => ({ index: keyed + offset, key })),
		};
	} catch {
		return rekeyAll(keys.length, at);
	}
};
