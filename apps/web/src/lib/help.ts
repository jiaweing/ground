/** The Ground docs: how the app works, Notion import, Ask AI and agents. */
export const DOCS_URL = "https://docs-ground.amajor.ai/docs";

interface TauriWindow extends Window {
	__TAURI_INTERNALS__?: {
		invoke: (command: string) => Promise<unknown>;
	};
}

/**
 * Opens the docs outside the app: a new tab in a browser, the default browser
 * from the desktop app (src-tauri/src/help.rs), where a link would otherwise
 * take over the app's own window.
 */
export const openDocs = (): void => {
	const internals = (window as TauriWindow).__TAURI_INTERNALS__;
	if (internals) {
		internals.invoke("open_docs").catch(() => undefined);
		return;
	}
	window.open(DOCS_URL, "_blank", "noopener,noreferrer");
};
