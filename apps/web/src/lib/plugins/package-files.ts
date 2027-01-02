import { FILE_LIMITS, PLUGIN_FILES } from "@ground/plugin-api/limits";
import { type Manifest, readManifest } from "@ground/plugin-api/manifest";

/** A plugin's three files, and the plugin they make. */

export type PluginFile = keyof typeof PLUGIN_FILES;

export interface PluginFiles {
	main: Uint8Array;
	manifest: Uint8Array;
	/** Null for a plugin without styles. */
	styles: Uint8Array | null;
}

/** A plugin that was read and checked. What runs is this, never a later read of the files. */
export interface PluginPackage {
	files: PluginFiles;
	/** Of all the files. What the user agreed to is kept with it, so other code with the same id is off. */
	hash: string;
	main: string;
	manifest: Manifest;
	styles: string;
}

export const tooLarge = (file: PluginFile): Error =>
	new Error(
		`${PLUGIN_FILES[file]} is larger than ${Math.round(FILE_LIMITS[file] / 1024).toLocaleString("en")} KB.`
	);

const textOf = (file: PluginFile, bytes: Uint8Array): string => {
	if (bytes.byteLength > FILE_LIMITS[file]) {
		throw tooLarge(file);
	}
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch (cause) {
		throw new Error(`${PLUGIN_FILES[file]} is not text.`, { cause });
	}
};

const sha256 = async (bytes: Uint8Array): Promise<string> => {
	const hash = await crypto.subtle.digest(
		"SHA-256",
		bytes as Uint8Array<ArrayBuffer>
	);
	return [...new Uint8Array(hash)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
};

/** One hash for the files. Each is hashed on its own first, so bytes cannot move from one to the next. */
const hashOf = async ({ main, manifest, styles }: PluginFiles) => {
	const parts = await Promise.all([
		sha256(manifest),
		sha256(main),
		styles ? sha256(styles) : "none",
	]);
	return sha256(new TextEncoder().encode(parts.join("\n")));
};

/** The plugin in `files`, or an error that says what is wrong with it. */
export const readPackage = async (
	files: PluginFiles
): Promise<PluginPackage> => {
	const manifest = readManifest(textOf("manifest", files.manifest));
	return {
		files,
		hash: await hashOf(files),
		main: textOf("main", files.main),
		manifest,
		styles: files.styles ? textOf("styles", files.styles) : "",
	};
};
