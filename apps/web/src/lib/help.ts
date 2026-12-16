/** The Ground docs: how the app works, Notion import, Ask AI and agents. */
export const DOCS_URL = "https://docs-ground.amajor.ai/docs";

/** Ground's code: open source under the MIT license. */
export const SOURCE_URL = "https://github.com/jiaweing/ground";

/** The installers for every system, on the docs site. */
export const DOWNLOAD_URL = "https://docs-ground.amajor.ai/docs/download";

/** Our own sites, which open in the same tab. */
const OWN_SITE = /(^|\.)amajor\.ai$/;

interface TauriWindow extends Window {
	__TAURI_INTERNALS__?: {
		invoke: (
			command: string,
			args?: Record<string, unknown>
		) => Promise<unknown>;
	};
}

/**
 * Opens an address from the app. The desktop app hands it to the default
 * browser (src-tauri/src/help.rs, which only opens its own fixed addresses),
 * where a link would otherwise take over the app's own window. In a browser,
 * our own sites (the docs) open in the same tab, so Back returns to the app,
 * and third-party sites (GitHub) open in a new tab.
 */
const openAddress = (url: string, command: string, newTab: boolean): void => {
	const internals = (window as TauriWindow).__TAURI_INTERNALS__;
	if (internals) {
		internals.invoke(command).catch(() => undefined);
		return;
	}
	if (newTab) {
		window.open(url, "_blank", "noopener,noreferrer");
		return;
	}
	window.location.assign(url);
};

/** Opens the docs: the same tab in a browser. */
export const openDocs = (): void => openAddress(DOCS_URL, "open_docs", false);

/** Opens the code on GitHub: a new tab in a browser. */
export const openSource = (): void =>
	openAddress(SOURCE_URL, "open_source", true);

/** Opens the download page on the docs: the same tab in a browser. */
export const openDownload = (): void =>
	openAddress(DOWNLOAD_URL, "open_download", false);

const WEB = /^(https?|mailto):$/;

/**
 * Opens a link from a page or a document: in the default browser or mail app
 * from the desktop and phone apps, in a new tab from a browser, unless it is
 * one of our own sites.
 */
export const openLink = (address: string): void => {
	let url: URL;
	try {
		url = new URL(address, "https://localhost");
	} catch {
		return;
	}
	if (!WEB.test(url.protocol)) {
		return;
	}
	const internals = (window as TauriWindow).__TAURI_INTERNALS__;
	if (internals) {
		internals.invoke("open_link", { url: url.href }).catch(() => undefined);
		return;
	}
	const own =
		url.protocol === "mailto:" ||
		url.origin === window.location.origin ||
		OWN_SITE.test(url.hostname);
	if (own) {
		window.location.assign(url.href);
		return;
	}
	window.open(url.href, "_blank", "noopener,noreferrer");
};
