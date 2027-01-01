import { describe, expect, test } from "bun:test";
import { drawerRest } from "@ground/ui/lib/drawer-rest";

const long = { full: 793, half: 422 };
const short = { full: null, half: 240 };

describe("where a phone drawer goes when let go", () => {
	test("a slow drag goes to the nearest of full, half and closed", () => {
		expect(drawerRest({ ...long, height: 700, speed: 0 })).toBe("full");
		expect(drawerRest({ ...long, height: 500, speed: 0 })).toBe("half");
		expect(drawerRest({ ...long, height: 300, speed: 0 })).toBe("half");
		expect(drawerRest({ ...long, height: 200, speed: 0 })).toBe("closed");
	});

	test("a flick decides by itself", () => {
		expect(drawerRest({ ...long, height: 450, speed: -0.8 })).toBe("full");
		expect(drawerRest({ ...long, height: 760, speed: 0.8 })).toBe("half");
		expect(drawerRest({ ...long, height: 400, speed: 0.8 })).toBe("closed");
		expect(drawerRest({ ...long, height: 200, speed: -0.8 })).toBe("half");
	});

	test("a short drawer keeps its height or closes", () => {
		expect(drawerRest({ ...short, height: 240, speed: -0.8 })).toBe("half");
		expect(drawerRest({ ...short, height: 200, speed: 0 })).toBe("half");
		expect(drawerRest({ ...short, height: 100, speed: 0 })).toBe("closed");
		expect(drawerRest({ ...short, height: 230, speed: 0.8 })).toBe("closed");
	});
});
