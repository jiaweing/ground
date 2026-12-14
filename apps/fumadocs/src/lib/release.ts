/**
 * Ground's GitHub releases: the files the docs offer for download. Shared by
 * the download buttons and the Markdown copy of each page.
 */

const REPO = "jiaweing/ground";
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
export const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;

/** The apps. Their file names carry the version, so they are found by pattern. */
export const INSTALLERS = [
	{ file: "Installer, .exe", find: /_x64-setup\.exe$/, system: "Windows" },
	{
		file: "Apple silicon and Intel, .dmg",
		find: /_universal\.dmg$/,
		system: "macOS",
	},
	{ file: ".AppImage", find: /_amd64\.AppImage$/, system: "Linux" },
	{
		file: ".deb, for Debian and Ubuntu",
		find: /_amd64\.deb$/,
		system: "Linux",
	},
	{ file: ".apk", find: /_android\.apk$/, system: "Android" },
];

/** The `ground` command for each system: file names that stay the same in every release. */
export const CLI_FILES = [
	{ file: "ground-windows-x64.exe", system: "Windows" },
	{ file: "ground-macos-arm64", system: "macOS, Apple silicon" },
	{ file: "ground-macos-x64", system: "macOS, Intel" },
	{ file: "ground-linux-x64", system: "Linux, x64" },
	{ file: "ground-linux-arm64", system: "Linux, Arm" },
];

export const cliUrl = (file: string) => `${RELEASES_PAGE}/download/${file}`;

const APP_LIST = INSTALLERS.map(
	({ file, system }) =>
		`- ${system}, ${file}: [latest release](${RELEASES_PAGE})`
).join("\n");

const CLI_LIST = CLI_FILES.map(
	({ file, system }) => `- ${system}: [\`${file}\`](${cliUrl(file)})`
).join("\n");

/** The Markdown copy of a page lists the files where the page shows buttons. */
export const downloadsAsMarkdown = (text: string): string =>
	text
		.replaceAll("<AppDownloads />", APP_LIST)
		.replaceAll("<CliDownloads />", CLI_LIST);
