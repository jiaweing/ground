import type { Page } from "@playwright/test";

export interface Variant {
	height: number;
	mobile: boolean;
	name: string;
	scheme: "light" | "dark";
	width: number;
}

/** What the seed step created, so scenes can open the right page. */
export interface SeedResult {
	pages: Record<string, string>;
}

export interface Scene {
	act?: (
		page: Page,
		context: { seed?: SeedResult; variant: Variant }
	) => Promise<void>;
	/** Shoot a fresh browser with no workspace content. */
	fresh?: boolean;
	name: string;
	path?: (seed?: SeedResult) => string;
}

/** Create content the way a user would. */
export function seedWorkspace(_page: Page): Promise<SeedResult> {
	return Promise.resolve({ pages: {} });
}

export const SCENES: Scene[] = [
	{
		act: async (page) => {
			await page.getByText("Start your workspace").waitFor();
		},
		fresh: true,
		name: "first-run",
	},
];
