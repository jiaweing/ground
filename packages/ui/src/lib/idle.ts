/**
 * Runs `work` when the browser has nothing else to do, or after `timeout` ms.
 * WebKit has no idle callback, so there it runs a moment later. Returns a
 * function that calls it off.
 */
export const whenIdle = (work: () => void, timeout = 500): (() => void) => {
	if (typeof requestIdleCallback === "function") {
		const id = requestIdleCallback(work, { timeout });
		return () => cancelIdleCallback(id);
	}
	const id = setTimeout(work, 30);
	return () => clearTimeout(id);
};
