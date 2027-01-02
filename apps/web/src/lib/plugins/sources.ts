import {
	FILE_LIMITS,
	PLUGIN_FILES,
	ZIP_ENTRIES,
	ZIP_LIMIT,
} from "@ground/plugin-api/limits";
import { type UnzipFileInfo, unzipSync } from "fflate";
import { invoke, isDesktop } from "@/lib/desktop-folder";
import {
	type PluginFile,
	type PluginFiles,
	type PluginPackage,
	readPackage,
	tooLarge,
} from "@/lib/plugins/package-files";

/**
 * Where plugins come from: a folder, a zip or a GitHub release. Only the three
 * files of a plugin are read, by their exact names, and where they came from
 * never decides where they are written (installed.ts).
 */

const KINDS: PluginFile[] = ["manifest", "main", "styles"];
/** Names that leave the folder they are unpacked in. */
const UNSAFE_NAME = /\\|^\/|^[a-z]:|(?:^|\/)\.\.(?:\/|$)/i;
const SITE = /^(?:https:\/\/)?(?:www\.)?github\.com\//i;
/** What a link to the releases of a repo has after the repo. */
const RELEASES = /\/releases(?:\/[\w.+/-]*)?$/i;
const REPO =
	/^([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100}?)(?:\.git)?\/?$/i;
/** What packing can add to a file that does not get smaller. */
const ZIP_SLACK = 1024;
const ONLY_DOTS = /^\.+$/;
const TAG = /^[\w.+-]{1,100}$/;
/** GitHub may take this long for one answer, as in the desktop shell. */
const WAIT_MS = 60_000;

const filesFrom = (
	found: Partial<Record<PluginFile, Uint8Array>>,
	place: string
): PluginFiles => {
	const { main, manifest, styles } = found;
	if (!manifest) {
		throw new Error(`There is no ${PLUGIN_FILES.manifest} in ${place}.`);
	}
	if (!main) {
		throw new Error(`There is no ${PLUGIN_FILES.main} in ${place}.`);
	}
	return { main, manifest, styles: styles ?? null };
};

/** A plugin from a folder pick, whose paths start with the folder's name. */
export const fromFolder = async (
	files: Iterable<File>
): Promise<PluginPackage> => {
	const found: Partial<Record<PluginFile, Uint8Array>> = {};
	for (const file of files) {
		const [, name, ...deeper] = file.webkitRelativePath.split("/");
		const kind = KINDS.find((each) => PLUGIN_FILES[each] === name);
		if (!kind || deeper.length > 0) {
			continue;
		}
		if (file.size > FILE_LIMITS[kind]) {
			throw tooLarge(kind);
		}
		// biome-ignore lint/performance/noAwaitInLoops: three small files at most
		found[kind] = new Uint8Array(await file.arrayBuffer());
	}
	return readPackage(filesFrom(found, "this folder"));
};

/** The names in a zip and the sizes it gives for them, without unpacking anything. */
const zipEntries = (bytes: Uint8Array): Map<string, UnzipFileInfo> => {
	const entries = new Map<string, UnzipFileInfo>();
	unzipSync(bytes, {
		filter: (entry) => {
			if (UNSAFE_NAME.test(entry.name) || entry.name.includes("\0")) {
				throw new Error("The zip has file names that leave its folder.");
			}
			if (entries.has(entry.name)) {
				throw new Error("The zip has the same file twice.");
			}
			if (entries.size >= ZIP_ENTRIES) {
				throw new Error("The zip has too many files for a plugin.");
			}
			entries.set(entry.name, entry);
			return false;
		},
	});
	return entries;
};

/** The folder in the zip that holds the manifest: none, or the one at its top. */
const folderIn = (names: Iterable<string>): string => {
	const manifests = [...names].filter((name) => {
		const parts = name.split("/");
		return parts.length <= 2 && parts.at(-1) === PLUGIN_FILES.manifest;
	});
	const top = manifests.find((name) => name === PLUGIN_FILES.manifest);
	const [first, second] = manifests;
	if (top || !first) {
		return "";
	}
	if (second) {
		throw new Error("The zip has more than one plugin.");
	}
	return first.slice(0, -PLUGIN_FILES.manifest.length);
};

/** A plugin from the bytes of a zip, with its files at the top or in one folder. */
export const readZip = (bytes: Uint8Array): PluginFiles => {
	const entries = zipEntries(bytes);
	const folder = folderIn(entries.keys());
	const wanted = new Map<string, PluginFile>();
	for (const kind of KINDS) {
		const name = `${folder}${PLUGIN_FILES[kind]}`;
		const entry = entries.get(name);
		if (!entry) {
			continue;
		}
		// No more than this is unpacked, so a zip cannot claim less and grow.
		if (entry.originalSize > FILE_LIMITS[kind]) {
			throw tooLarge(kind);
		}
		if (entry.size > entry.originalSize + ZIP_SLACK) {
			throw new Error("The zip gives a wrong size for a file.");
		}
		wanted.set(name, kind);
	}
	const found: Partial<Record<PluginFile, Uint8Array>> = {};
	const unpacked = unzipSync(bytes, { filter: ({ name }) => wanted.has(name) });
	for (const [name, kind] of wanted) {
		found[kind] = unpacked[name];
	}
	return filesFrom(found, "this zip");
};

const NOT_A_ZIP = "This file is not a zip that can be read.";

export const fromZip = async (file: File): Promise<PluginPackage> => {
	if (file.size > ZIP_LIMIT) {
		throw new Error(
			`The zip is larger than ${Math.round(ZIP_LIMIT / 1024 / 1024)} MB.`
		);
	}
	const bytes = new Uint8Array(await file.arrayBuffer());
	// Every zip starts with PK. What fflate says about other files means nothing to people.
	if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
		throw new Error(NOT_A_ZIP);
	}
	return readPackage(readZip(bytes));
};

/** `owner/repo` from what was typed or pasted, or null. */
export const repoFrom = (typed: string): string | null => {
	const text = typed.trim();
	const path = text.replace(SITE, "");
	const repo = path === text ? text : path.replace(RELEASES, "");
	const [, owner, name] = repo.match(REPO) ?? [];
	return owner && name && !ONLY_DOTS.test(name) ? `${owner}/${name}` : null;
};

/** What the desktop shell gives for a release (src-tauri/src/plugin.rs). */
interface Release {
	main: string;
	manifest: string;
	styles: string | null;
}

/** A file's bytes, as far as `limit`. Null when it is not there. */
const download = async (
	address: string,
	kind: PluginFile
): Promise<Uint8Array | null> => {
	const response = await fetch(address, {
		credentials: "omit",
		referrerPolicy: "no-referrer",
		signal: AbortSignal.timeout(WAIT_MS),
	});
	if (response.status === 404) {
		return null;
	}
	if (!response.ok) {
		throw new Error(`GitHub answered with an error (${response.status}).`);
	}
	const reader = response.body?.getReader();
	const parts: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	while (reader) {
		// biome-ignore lint/performance/noAwaitInLoops: one piece comes after the other
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		size += value.byteLength;
		if (size > FILE_LIMITS[kind]) {
			await reader.cancel();
			throw tooLarge(kind);
		}
		parts.push(value);
	}
	return new Uint8Array(await new Blob(parts).arrayBuffer());
};

const latestTag = async (repo: string): Promise<string> => {
	const response = await fetch(
		`https://api.github.com/repos/${repo}/releases/latest`,
		{
			credentials: "omit",
			referrerPolicy: "no-referrer",
			signal: AbortSignal.timeout(WAIT_MS),
		}
	);
	if (response.status === 404) {
		throw new Error(`${repo} has no public release.`);
	}
	if (response.status === 403 || response.status === 429) {
		throw new Error("GitHub allows no more requests for now. Try in an hour.");
	}
	const { tag_name: tag } = response.ok
		? ((await response.json()) as { tag_name?: unknown })
		: {};
	if (typeof tag !== "string" || !TAG.test(tag)) {
		throw new Error("GitHub gave no release that can be read.");
	}
	return tag;
};

/**
 * The files as the repo had them at the tag of its latest release. A browser
 * cannot read the files attached to a release, because GitHub does not let
 * other sites fetch those, and it does let them read a repo's files.
 */
const fromTag = async (repo: string): Promise<PluginFiles> => {
	const tag = await latestTag(repo);
	const at = (kind: PluginFile) =>
		download(
			`https://raw.githubusercontent.com/${repo}/refs/tags/${encodeURIComponent(tag)}/${PLUGIN_FILES[kind]}`,
			kind
		);
	const [manifest, main, styles] = await Promise.all([
		at("manifest"),
		at("main"),
		at("styles"),
	]);
	return filesFrom(
		{
			main: main ?? undefined,
			manifest: manifest ?? undefined,
			styles: styles ?? undefined,
		},
		`${repo} at ${tag}`
	);
};

/** The plugin in the latest release of a GitHub repo. */
export const fromGithub = async (repo: string): Promise<PluginPackage> => {
	const release = isDesktop()
		? await invoke<Release | null>("plugin_release", { repo }).catch(
				(cause) => {
					throw new Error(String(cause), { cause });
				}
			)
		: null;
	if (!release) {
		return readPackage(await fromTag(repo));
	}
	const encoder = new TextEncoder();
	return readPackage({
		main: encoder.encode(release.main),
		manifest: encoder.encode(release.manifest),
		styles: release.styles === null ? null : encoder.encode(release.styles),
	});
};
