/**
 * Right after a release some of the new files can be missing for about a
 * minute (#53). A page that needs one of them waits a moment and loads again
 * by itself, three times at most, before it says that Ground stopped working.
 */

/** How often this tab did so, and when it last did: `[2, 1767330000000]`. */
const KEPT = "ground:reloads";
/** The wait before each try, in ms. Together they cover that minute. */
const WAITS = [2000, 10_000, 40_000];
/** After this long, in ms, a missing file counts as a new problem. */
const FORGET = 300_000;

interface ReloadWindow extends Window {
	/** Plans the next try. False when there is none left, or no connection. */
	groundReload?: () => boolean;
}

/**
 * Runs in <head>, before the files it is about. It watches the scripts and
 * styles of the page itself; `reloadMissing` is for what is fetched later.
 * Without session storage it cannot count, so it does not try.
 */
export const WATCH_MISSING = `(() => {
	let planned = false;
	window.groundReload = () => {
		if (planned) return true;
		try {
			const [tries, last] = JSON.parse(sessionStorage.getItem("${KEPT}") || "[0,0]");
			const count = Date.now() - last > ${FORGET} ? 0 : tries;
			const wait = ${JSON.stringify(WAITS)}[count];
			if (!(wait && navigator.onLine)) return false;
			sessionStorage.setItem("${KEPT}", JSON.stringify([count + 1, Date.now() + wait]));
			setTimeout(() => location.reload(), wait);
			planned = true;
		} catch {}
		return planned;
	};
	const missed = ({ target }) => {
		if (target instanceof Element && target.matches("script, link[rel=stylesheet]")) window.groundReload();
	};
	addEventListener("error", missed, true);
	addEventListener("load", () => removeEventListener("error", missed, true));
})()`;

/** Whether the app failed on a missing file and now loads again by itself. */
export const reloadMissing = (error: Error): boolean =>
	error.name === "ChunkLoadError" &&
	(window as ReloadWindow).groundReload?.() === true;
