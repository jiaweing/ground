/**
 * Notes when each part of the app is first on screen, in ms since the page
 * started to load. Runs in the page before the app does, so it must stay
 * self-contained. Read `window.groundTimes` after.
 */
export interface GroundTimes {
	/** The text of the open page can be edited. */
	editor?: number;
	/** The sidebar is there, with or without pages. */
	frame?: number;
	/** The page list has a page. */
	pages?: number;
	/** The text of the open page can be read. */
	text?: number;
}

export interface ProbedWindow extends Window {
	groundTimes?: GroundTimes;
}

export const probe = () => {
	const times: GroundTimes = {};
	(window as ProbedWindow).groundTimes = times;
	const parts: [keyof GroundTimes, () => boolean][] = [
		["frame", () => document.querySelector('[data-slot="sidebar"]') !== null],
		["pages", () => document.querySelector("[data-tree-path]") !== null],
		[
			"text",
			() =>
				(document.querySelector('[aria-label="Page content"]')?.textContent
					?.length ?? 0) > 0,
		],
		[
			"editor",
			() =>
				(document.querySelector(
					'[aria-label="Page content"][contenteditable="true"]'
				)?.textContent?.length ?? 0) > 0,
		],
	];
	const look = () => {
		for (const [name, shown] of parts) {
			if (times[name] === undefined && shown()) {
				times[name] = 0;
				// The time the frame that holds it is drawn.
				requestAnimationFrame(() =>
					setTimeout(() => {
						times[name] = Math.round(performance.now());
					})
				);
			}
		}
		if (parts.every(([name]) => times[name] !== undefined)) {
			observer.disconnect();
		}
	};
	const observer = new MutationObserver(look);
	observer.observe(document, {
		attributeFilter: ["contenteditable"],
		attributes: true,
		childList: true,
		subtree: true,
	});
};
