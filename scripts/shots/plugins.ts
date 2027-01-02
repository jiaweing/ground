import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type Scene, writePages } from "./scenes";

const EXAMPLE = join(import.meta.dirname, "../../examples/plugins/page-stats");
const SEARCH = "Search pages or type a command";

/** Settings, on the plugins of the workspace. */
const openPlugins = async (page: Page): Promise<void> => {
	await page.keyboard.press("ControlOrMeta+,");
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.getByRole("button", { exact: true, name: "Plugins" })
		.click();
	// It is off until the plugins of the workspace are read.
	await page
		.getByRole("button", { disabled: false, name: "Add a plugin" })
		.waitFor();
};

/** The example plugin: what it asks for, its row in Settings, and its panel. */
export const PLUGIN_SCENES: Scene[] = [
	{
		act: async (page, { shot, variant }) => {
			await writePages(page, variant);
			await openPlugins(page);
			await page.getByLabel("Plugin folder").setInputFiles(EXAMPLE);
			const ask = page.getByRole("dialog", { name: "Turn on Page stats?" });
			await ask.getByText("Read your pages").waitFor();
			await page.waitForTimeout(400);
			await shot?.("ask");
			await ask.getByRole("button", { exact: true, name: "Turn on" }).click();
			await ask.waitFor({ state: "hidden" });
			await page
				.getByRole("switch", { checked: true, name: "Page stats" })
				.waitFor();
			await page.waitForTimeout(400);
			await shot?.("settings");
			await page.getByRole("button", { name: "Close settings" }).click();
			await page.keyboard.press("ControlOrMeta+k");
			await page.getByPlaceholder(SEARCH).fill("Page stats: Open");
			await page
				.getByRole("option", {
					exact: true,
					name: "Page stats: Open Page stats",
				})
				.click();
			await page
				.locator('[data-slot="plugin-panel"]')
				.frameLocator("iframe")
				.getByText("Minutes to read")
				.waitFor();
		},
		fresh: true,
		name: "plugins",
		only: "desktop",
	},
];
