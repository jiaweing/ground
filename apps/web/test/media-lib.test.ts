import { describe, expect, test } from "bun:test";
import { nextSpeed, playTime } from "@ground/ui/lib/playback";
import { fitOf, zoomStep } from "@ground/ui/lib/zoom";

describe("the zoom of a picture", () => {
	const margin = { height: 100, width: 50 };

	test("fits a large picture and leaves a small one at its size", () => {
		const area = { height: 600, width: 1050 };
		expect(fitOf({ height: 500, width: 2000 }, area, margin)).toBe(0.5);
		expect(fitOf({ height: 1000, width: 1000 }, area, margin)).toBe(0.5);
		expect(fitOf({ height: 80, width: 120 }, area, margin)).toBe(1);
	});

	test("goes a step at a time and stops at the ends", () => {
		expect(zoomStep(0.62, 1)).toBe(0.75);
		expect(zoomStep(0.62, -1)).toBe(0.5);
		expect(zoomStep(4, 1)).toBe(4);
		expect(zoomStep(0.25, -1)).toBe(0.25);
	});
});

describe("the video player", () => {
	test("writes a time with hours only when there are any", () => {
		expect(playTime(7.9)).toBe("0:07");
		expect(playTime(760)).toBe("12:40");
		expect(playTime(3723)).toBe("1:02:03");
		expect(playTime(Number.POSITIVE_INFINITY)).toBe("0:00");
	});

	test("goes through the speeds and back to normal", () => {
		expect(nextSpeed(1)).toBe(1.25);
		expect(nextSpeed(2)).toBe(0.5);
		expect(nextSpeed(0.75)).toBe(1);
	});
});
