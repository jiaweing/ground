/**
 * The first visit to the web app (docs/plan.md, Performance). The editor is a
 * large download, so the first lines of the guide are in the page itself and
 * show before any script has run. <html data-first-visit> shows them, and it
 * goes once the guide is open in the editor, which draws the same lines in the
 * same place.
 */

export const GUIDE_TITLE = "Getting started";
/** The page a new workspace opens on. */
export const GUIDE_PATH = `${GUIDE_TITLE}.md`;
export const GUIDE_INTRO =
	"Ground keeps your notes as Markdown files on your device. There is no account and nothing is uploaded, so Obsidian or any text editor can open the same files.";
export const GUIDE_NOTE =
	"This is an ordinary page. Edit it, tick the boxes, or move it to trash when you are done.";

/** Runs in <head>: no page in the address, nothing saved here yet, and not the desktop app. */
export const MARK_FIRST_VISIT = `try { if (!(location.search || "__TAURI_INTERNALS__" in window || Object.keys(localStorage).some((key) => key.startsWith("ground:")))) document.documentElement.dataset.firstVisit = "" } catch {}`;

export const endFirstVisit = (): void => {
	delete document.documentElement.dataset.firstVisit;
};
