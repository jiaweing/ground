/** The end of the address that makes the app fail on purpose (components/problem-watch.tsx). */
export const TEST_HASH = "#test-problem";

/** Loads the app again, without the test error when there was one. */
export const reloadApp = (): void => {
	if (window.location.hash === TEST_HASH) {
		const { pathname, search } = window.location;
		window.history.replaceState(null, "", pathname + search);
	}
	window.location.reload();
};
