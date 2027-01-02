import { whenIdle } from "@ground/ui/lib/idle";
import { useCallback, useEffect, useState } from "react";

/**
 * Parts of the app in files of their own (docs/plan.md, Performance): the
 * window shows without them, and each is fetched when it is first wanted or
 * when there is nothing else to do, whichever comes first.
 */
export interface Part<T> {
	/** Fetches it once. A failed fetch is tried again by the next call. */
	load: () => Promise<T>;
	/** What was fetched, or null when that is still to come. */
	now: () => T | null;
}

export const part = <T>(fetchPart: () => Promise<T>): Part<T> => {
	let got: T | null = null;
	let loading: Promise<T> | null = null;
	return {
		load: () => {
			loading ??= fetchPart().then(
				(value) => {
					got = value;
					return value;
				},
				(error) => {
					loading = null;
					throw error;
				}
			);
			return loading;
		},
		now: () => got,
	};
};

const pause = (): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve);
	});

/**
 * Runs each step in a task of its own, in order, so a tap, a key or a paint
 * comes in between instead of waiting for all of them.
 */
export const inSteps = async (steps: readonly (() => unknown)[]) => {
	for (const step of steps) {
		step();
		// biome-ignore lint/performance/noAwaitInLoops: the pause is the point
		await pause();
	}
};

interface PartState<T> {
	failed: boolean;
	part: T | null;
}

/** A part while `wanted`: null until it is there, `failed` when it did not come. */
export const usePart = <T>(
	from: Part<T>,
	wanted: boolean
): PartState<T> & { retry: () => void } => {
	const [state, setState] = useState<PartState<T>>(() => ({
		failed: false,
		part: from.now(),
	}));
	const waiting = wanted && state.part === null && !state.failed;
	useEffect(() => {
		if (!waiting) {
			return;
		}
		let live = true;
		const settle = (next: PartState<T>) => {
			if (live) {
				setState(next);
			}
		};
		from.load().then(
			(value) => settle({ failed: false, part: value }),
			() => settle({ failed: true, part: null })
		);
		return () => {
			live = false;
		};
	}, [from, waiting]);
	const retry = useCallback(() => setState({ failed: false, part: null }), []);
	return { ...state, retry };
};

/** How long a part waits for someone who keeps typing. */
const IDLE_WITHIN_MS = 3000;

const idle = (): Promise<void> =>
	new Promise((resolve) => {
		whenIdle(resolve, IDLE_WITHIN_MS);
	});

/**
 * Fetches parts one after the other, each when there is nothing else to do,
 * so a first click on them does not wait and typing is not held up.
 */
export const loadAll = async (parts: readonly Part<unknown>[]) => {
	for (const each of parts) {
		// biome-ignore lint/performance/noAwaitInLoops: in the background, one at a time
		await idle()
			.then(each.load)
			.catch(() => undefined);
	}
};
