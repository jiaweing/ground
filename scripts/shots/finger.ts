import type { Page } from "@playwright/test";

/**
 * A real finger for the scenes: touches go in through the browser's own input,
 * at a pace of their own, and the page says how fast they came.
 */

export interface Point {
	x: number;
	y: number;
}

const FRAME_MS = 16;
/** From this speed on, in px per ms, a finger counts as flicking. */
const FLICK = 0.4;

export const say = (text: string): void => {
	process.stdout.write(`measure ${text}\n`);
};

const pause = (ms: number): Promise<void> =>
	new Promise((done) => {
		setTimeout(done, Math.max(0, ms));
	});

/**
 * Moves a finger from one point to another in `ms`, rests it for `rest` ms and
 * lifts it. The moves go out on time, whatever the page is busy with. Returns
 * the speed the page saw, in px per ms.
 */
export async function glide(
	page: Page,
	from: Point,
	to: Point,
	{ ms, rest = 0 }: { ms: number; rest?: number }
): Promise<number> {
	await page.evaluate(() => {
		const seen: [time: number, x: number, y: number][] = [];
		Object.assign(window, { shotsFinger: seen });
		const note = (event: TouchEvent) => {
			const { 0: touch } = event.changedTouches;
			if (touch) {
				seen.push([event.timeStamp, touch.clientX, touch.clientY]);
			}
		};
		const options = { capture: true, passive: true };
		window.addEventListener("touchstart", note, options);
		window.addEventListener("touchmove", note, options);
		window.addEventListener(
			"touchend",
			() => {
				window.removeEventListener("touchstart", note, options);
				window.removeEventListener("touchmove", note, options);
			},
			{ capture: true, once: true }
		);
	});
	const client = await page.context().newCDPSession(page);
	const sent: Promise<unknown>[] = [];
	const send = (
		type: "touchEnd" | "touchMove" | "touchStart",
		touchPoints: Point[]
	) => {
		sent.push(client.send("Input.dispatchTouchEvent", { touchPoints, type }));
	};
	const steps = Math.max(2, Math.round(ms / FRAME_MS));
	const began = performance.now();
	send("touchStart", [from]);
	for (let step = 1; step <= steps; step += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each move has its own time
		await pause(began + (step * ms) / steps - performance.now());
		send("touchMove", [
			{
				x: from.x + ((to.x - from.x) * step) / steps,
				y: from.y + ((to.y - from.y) * step) / steps,
			},
		]);
	}
	await pause(rest);
	send("touchEnd", []);
	await Promise.all(sent);
	await client.detach();
	const seen = await page.evaluate(
		() =>
			(window as unknown as { shotsFinger: [number, number, number][] })
				.shotsFinger
	);
	const [first] = seen;
	const last = seen.at(-1);
	if (!(first && last) || last[0] <= first[0]) {
		throw new Error("The page saw no finger move");
	}
	return (
		Math.hypot(last[1] - first[1], last[2] - first[2]) / (last[0] - first[0])
	);
}

/** A quick flick, up or down by `by` or sideways by `across`. */
export async function flick(
	page: Page,
	from: Point,
	{ across = 0, by = 0 }: { across?: number; by?: number }
): Promise<number> {
	const speed = await glide(
		page,
		from,
		{ x: from.x + across, y: from.y + by },
		{ ms: 110 }
	);
	if (speed < FLICK) {
		throw new Error(`The finger was too slow for a flick: ${speed.toFixed(2)}`);
	}
	return speed;
}
