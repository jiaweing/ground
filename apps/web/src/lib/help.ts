/** The Ground docs: how the app works, Notion import, Ask AI and agents. */
export const DOCS_URL = "https://docs-ground.amajor.ai/docs";

/** Ground's code: open source under the MIT license. */
export const SOURCE_URL = "https://github.com/jiaweing/ground";

/** The installers for every system, on the docs site. */
export const DOWNLOAD_URL = "https://docs-ground.amajor.ai/docs/download";

interface TauriWindow extends Window {
	__TAURI_INTERNALS__?: {
		invoke: (command: string) => Promise<unknown>;
	};
}

/**
 * Opens an address outside the app: a new tab in a browser, the default
 * browser from the desktop app (src-tauri/src/help.rs, which only opens its
 * own fixed addresses), where a link would otherwise take over the app's own
 * window.
 */
const openOutside = (url: string, command: string): void => {
	const internals = (window as TauriWindow).__TAURI_INTERNALS__;
	if (internals) {
		internals.invoke(command).catch(() => undefined);
		return;
	}
	window.open(url, "_blank", "noopener,noreferrer");
};

/** Opens the docs outside the app. */
export const openDocs = (): void => openOutside(DOCS_URL, "open_docs");

/** Opens the code on GitHub outside the app. */
export const openSource = (): void => openOutside(SOURCE_URL, "open_source");

/** Opens the download page outside the app. */
export const openDownload = (): void =>
	openOutside(DOWNLOAD_URL, "open_download");
