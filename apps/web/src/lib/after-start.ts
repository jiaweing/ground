import { whenIdle } from "@ground/ui/lib/idle";
import { endFirstVisit } from "@/lib/first-visit";

/** Work that can wait for the page opens with no page on screen too, after this long. */
const LATEST_MS = 5000;

let show: () => void = () => undefined;
const shown = new Promise<void>((resolve) => {
	show = resolve;
});

/** Called once there is something to read on screen: a page, a file or the first-run choices. */
export const pageShown = (): void => {
	endFirstVisit();
	show();
};

/**
 * Runs `work` once the first page is on screen and the browser is idle, so
 * what the page does not need (search models, dialogs) never holds it up.
 * After that it runs when idle.
 */
export const afterStart = (work: () => void): void => {
	const late = new Promise<void>((resolve) => {
		setTimeout(resolve, LATEST_MS);
	});
	Promise.race([shown, late]).then(() => whenIdle(work));
};
