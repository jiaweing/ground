import { later } from "@/components/later";
import { guide } from "@/lib/open-pages";
import { inSteps, loadAll, part } from "@/lib/parts";

/**
 * What the window does not need to show a page, each in a file of its own.
 * `loadParts` fetches them once the page is there, so they open at once and
 * also work without a connection.
 */

/** A slow phone has its processor for the editor alone this long. */
const QUIET_MS = 5000;

const askPanel = part(() =>
	import("@/components/ask-panel").then((file) => file.AskPanel)
);
const commandPalette = part(() =>
	import("@/components/command-palette").then((file) => file.CommandPalette)
);
const exportDialog = part(() =>
	import("@/components/export-dialog").then((file) => file.ExportDialog)
);
const importDialog = part(() =>
	import("@/components/import-dialog").then((file) => file.ImportDialog)
);
const movePicker = part(() =>
	import("@/components/move-picker").then((file) => file.MovePicker)
);
const notionImportDialog = part(() =>
	import("@/components/notion-import-dialog").then(
		(file) => file.NotionImportDialog
	)
);
/** Back in the Android app. Fetching it is enough. */
const androidBack = part(() => import("@/lib/android-back"));
/** What moves a drawer on phones. The drawer itself opens without it. */
const phoneDrawer = part(() => import("@ground/ui/lib/phone-drawer"));
/** Fetched here so the error screen also shows without a connection. */
const problemScreen = part(() => import("@/components/problem-screen"));
const reportDialog = part(() =>
	import("@/components/report-dialog").then((file) => file.ReportDialog)
);
const settingsDialog = part(() =>
	import("@/components/settings-dialog").then((file) => file.SettingsDialog)
);
const trashDialog = part(() =>
	import("@/components/trash-dialog").then((file) => file.TrashDialog)
);
/** Runs the plugins of a workspace that has any turned on (plugin-slot.tsx). */
export const plugins = part(() =>
	import("@/components/plugins").then((file) => file.Plugins)
);
/** A page with its editor. Fetched at the start, next to the folder being read. */
export const pageView = part(async () => {
	const { before, pageViewNow } = await import("@/components/page-steps");
	await inSteps(before);
	return pageViewNow();
});
/** Search by meaning: its index, kept up to date in the background. */
export const semantic = part(() => import("@/lib/semantic"));
/** The rows and views of a database page. */
export const databaseView = part(async () => {
	const [
		{ DatabaseView, databaseSchemaOf },
		{ viewsOf, viewToFrontMatter },
		{ syncBaseFile },
	] = await Promise.all([
		import("@/components/database-view"),
		import("@ground/core/model/view"),
		import("@/lib/base-file"),
	]);
	return {
		DatabaseView,
		databaseSchemaOf,
		syncBaseFile,
		viewsOf,
		viewToFrontMatter,
	};
});

/** What makes, moves, copies and trashes pages. */
export const changes = part(async () => {
	const [pages, dropPages, blockMoves] = await Promise.all([
		import("@/lib/pages"),
		import("@/lib/drop-pages"),
		import("@/lib/block-moves"),
	]);
	return { ...pages, ...dropPages, ...blockMoves };
});

export const AskPanel = later(askPanel);
export const CommandPalette = later(commandPalette);
export const ExportDialog = later(exportDialog);
export const ImportDialog = later(importDialog);
export const MovePicker = later(movePicker);
export const NotionImportDialog = later(notionImportDialog);
export const ReportDialog = later(reportDialog);
export const SettingsDialog = later(settingsDialog);
export const TrashDialog = later(trashDialog);

export const loadParts = async (): Promise<void> => {
	await loadAll([phoneDrawer, androidBack, changes]);
	await new Promise((resolve) => {
		setTimeout(resolve, QUIET_MS);
	});
	await loadAll([
		commandPalette,
		settingsDialog,
		databaseView,
		askPanel,
		movePicker,
		trashDialog,
		importDialog,
		exportDialog,
		notionImportDialog,
		reportDialog,
		problemScreen,
		plugins,
		guide,
	]);
};
