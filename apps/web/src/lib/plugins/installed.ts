import {
	FILE_LIMITS,
	PLUGIN_FILES,
	PLUGINS_SHOWN,
} from "@ground/plugin-api/limits";
import { isPluginId } from "@ground/plugin-api/manifest";
import {
	type PluginFile,
	type PluginPackage,
	readPackage,
	tooLarge,
} from "@/lib/plugins/package-files";
import { entriesOf } from "@/lib/scan";
import { dirAt, type Workspace, writeText } from "@/lib/workspace";

/** The plugins of a workspace, in `.ground/plugins/<id>/` (docs/format.md). */

const PLUGINS_DIR = ".ground/plugins";

export interface Installed {
	id: string;
	/** Null when the folder does not hold a plugin that can be read. */
	pack: PluginPackage | null;
	problem: string | null;
}

const missing = (cause: unknown): boolean =>
	cause instanceof DOMException && cause.name === "NotFoundError";

/** A file's bytes, or null when it is not there. Its size is looked at before it is read. */
const readBytes = async (
	dir: FileSystemDirectoryHandle,
	kind: PluginFile
): Promise<Uint8Array | null> => {
	const handle = await dir
		.getFileHandle(PLUGIN_FILES[kind])
		.catch((cause: unknown) => {
			if (missing(cause)) {
				return null;
			}
			throw cause;
		});
	const file = await handle?.getFile();
	if (!file) {
		return null;
	}
	if (file.size > FILE_LIMITS[kind]) {
		throw tooLarge(kind);
	}
	return new Uint8Array(await file.arrayBuffer());
};

const readInstalled = async (
	dir: FileSystemDirectoryHandle,
	id: string
): Promise<Installed> => {
	try {
		const [manifest, main, styles] = await Promise.all([
			readBytes(dir, "manifest"),
			readBytes(dir, "main"),
			readBytes(dir, "styles"),
		]);
		if (!(manifest && main)) {
			throw new Error(
				`${manifest ? PLUGIN_FILES.main : PLUGIN_FILES.manifest} is missing.`
			);
		}
		const pack = await readPackage({ main, manifest, styles });
		if (pack.manifest.id !== id) {
			throw new Error("The id in manifest.json is not the folder's name.");
		}
		return { id, pack, problem: null };
	} catch (cause) {
		return {
			id,
			pack: null,
			problem: cause instanceof Error ? cause.message : String(cause),
		};
	}
};

/** Every plugin in the workspace, by name. A folder whose name cannot be an id is left out. */
export const installedPlugins = async (
	workspace: Workspace
): Promise<Installed[]> => {
	const dir = await dirAt(workspace.root, PLUGINS_DIR).catch(() => null);
	if (!dir) {
		return [];
	}
	const folders: [string, FileSystemDirectoryHandle][] = [];
	for await (const [name, handle] of entriesOf(dir)) {
		if (
			handle.kind === "directory" &&
			isPluginId(name) &&
			folders.length < PLUGINS_SHOWN
		) {
			folders.push([name, handle as FileSystemDirectoryHandle]);
		}
	}
	const found: Installed[] = [];
	for (const [id, folder] of folders) {
		// biome-ignore lint/performance/noAwaitInLoops: one plugin's files in memory at a time while hashing
		found.push(await readInstalled(folder, id));
	}
	const nameOf = ({ id, pack }: Installed) => pack?.manifest.name ?? id;
	return found.sort((left, right) =>
		nameOf(left).localeCompare(nameOf(right))
	);
};

export const removeInstalled = async (
	workspace: Workspace,
	id: string
): Promise<void> => {
	if (!isPluginId(id)) {
		throw new Error("That is not a plugin.");
	}
	const dir = await dirAt(workspace.root, PLUGINS_DIR).catch(() => null);
	await dir?.removeEntry(id, { recursive: true }).catch((cause: unknown) => {
		if (!missing(cause)) {
			throw cause;
		}
	});
};

/**
 * Writes a plugin in place of the one with its id. The manifest goes last, so
 * a write that stops halfway leaves something that does not read as a plugin.
 */
export const writeInstalled = async (
	workspace: Workspace,
	{ files, manifest }: PluginPackage
): Promise<void> => {
	await removeInstalled(workspace, manifest.id);
	const folder = `${PLUGINS_DIR}/${manifest.id}`;
	const write = (kind: PluginFile, bytes: Uint8Array) =>
		writeText(
			workspace.root,
			`${folder}/${PLUGIN_FILES[kind]}`,
			new Blob([bytes as Uint8Array<ArrayBuffer>])
		);
	await write("main", files.main);
	if (files.styles) {
		await write("styles", files.styles);
	}
	await write("manifest", files.manifest);
};
