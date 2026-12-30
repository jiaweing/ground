"use client";

import { useSyncExternalStore } from "react";

/**
 * A choice saved on this device under `key`: a hook that reads it, in step
 * across components and tabs, and a function that sets it. The first of
 * `choices` stands when nothing is saved.
 */
export const storedChoice = <Choice extends string>(
	key: string,
	choices: readonly [Choice, ...Choice[]]
) => {
	const [fallback] = choices;

	const read = (): Choice => {
		try {
			const value = localStorage.getItem(key);
			return choices.find((choice) => choice === value) ?? fallback;
		} catch {
			return fallback;
		}
	};

	const subscribe = (onChange: () => void) => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === key) {
				onChange();
			}
		};
		window.addEventListener(key, onChange);
		window.addEventListener("storage", onStorage);
		return () => {
			window.removeEventListener(key, onChange);
			window.removeEventListener("storage", onStorage);
		};
	};

	return {
		set: (choice: Choice) => {
			localStorage.setItem(key, choice);
			window.dispatchEvent(new Event(key));
		},
		useChoice: (): Choice =>
			useSyncExternalStore(subscribe, read, () => fallback),
	};
};
