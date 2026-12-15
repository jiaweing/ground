/**
 * Ground's GitHub releases: the files the docs offer for download. Shared by
 * the download buttons and the Markdown copy of each page.
 */

const REPO = "jiaweing/ground";
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
export const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;

/** A system Ground can be opened on. `ios` has no installer: it uses the web app. */
export type System = "android" | "ios" | "linux" | "macos" | "windows";

export interface Installer {
	/** What the file is, under the system's name. */
	file: string;
	/** Matches the file's name in a release; the name carries the version. */
	find: RegExp;
	system: Exclude<System, "ios">;
	title: string;
}

/**
 * The apps. The first entry of a system is the one offered to a visitor on
 * that system.
 */
export const INSTALLERS: Installer[] = [
	{
		file: "Installer, .exe",
		find: /_x64-setup\.exe$/,
		system: "windows",
		title: "Windows",
	},
	{
		file: ".msi, installs for every user of the computer",
		find: /_x64_en-US\.msi$/,
		system: "windows",
		title: "Windows",
	},
	{
		file: "Apple silicon and Intel, .dmg",
		find: /_universal\.dmg$/,
		system: "macos",
		title: "macOS",
	},
	{
		file: ".AppImage",
		find: /_amd64\.AppImage$/,
		system: "linux",
		title: "Linux",
	},
	{
		file: ".deb, for Debian and Ubuntu",
		find: /_amd64\.deb$/,
		system: "linux",
		title: "Linux",
	},
	{
		file: ".rpm, for Fedora and openSUSE",
		find: /\.x86_64\.rpm$/,
		system: "linux",
		title: "Linux",
	},
	{
		file: ".apk",
		find: /_android\.apk$/,
		system: "android",
		title: "Android",
	},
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
	({ file, title }) => `- ${title}, ${file}: [latest release](${RELEASES_PAGE})`
).join("\n");

const CLI_LIST = CLI_FILES.map(
	({ file, system }) => `- ${system}: [\`${file}\`](${cliUrl(file)})`
).join("\n");

/** The Markdown copy of a page lists the files where the page shows buttons. */
export const downloadsAsMarkdown = (text: string): string =>
	text
		.replaceAll("<AppDownloads />", APP_LIST)
		.replaceAll("<CliDownloads />", CLI_LIST);
