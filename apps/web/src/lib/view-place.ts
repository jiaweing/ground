import { useState } from "react";

/**
 * Where the reader is in a view, such as the month of a calendar: kept for
 * the tab, so a reload, Back and Forward come back to it. It is not part of
 * the view, which others open too.
 */
export const useViewPlace = <T>(
	key: string,
	first: T,
	valid: (saved: unknown) => saved is T
): [T, (next: T) => void] => {
	const [place, setPlace] = useState<T>(() => {
		try {
			const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
			return valid(saved) ? saved : first;
		} catch {
			return first;
		}
	});
	const keep = (next: T) => {
		setPlace(next);
		try {
			sessionStorage.setItem(key, JSON.stringify(next));
		} catch {
			// Only the place is lost.
		}
	};
	return [place, keep];
};

export const isWhole = (saved: unknown): saved is number =>
	Number.isInteger(saved);
