import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { z } from "zod";

/** Owner read and write only. Windows ignores the mode and applies the folder's ACL, so keys prefer the keychain. */
const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIR_MODE = 0o700;

/** Temp file then rename, so a crash never leaves half a file. */
export const writePrivateFile = async (
	path: string,
	data: string | Uint8Array
): Promise<void> => {
	await mkdir(dirname(path), { mode: PRIVATE_DIR_MODE, recursive: true });
	const temp = `${path}.${randomUUID()}.tmp`;
	await writeFile(temp, data, { mode: PRIVATE_FILE_MODE });
	await chmod(temp, PRIVATE_FILE_MODE);
	await rename(temp, path);
};

/**
 * Creates the workspace's sync folder when it is missing, with a `.gitignore` of `*` in it, so a
 * workspace kept in git never commits device state, paired devices or partial assets.
 */
export const prepareSyncDir = async (syncDir: string): Promise<void> => {
	await mkdir(syncDir, { mode: PRIVATE_DIR_MODE, recursive: true });
	try {
		await writeFile(join(syncDir, ".gitignore"), "*\n", { flag: "wx" });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
			throw error;
		}
	}
};

export const writeJson = (path: string, value: unknown): Promise<void> =>
	writePrivateFile(path, `${JSON.stringify(value, null, "\t")}\n`);

/** Parsed file contents, or null when the file does not exist. */
export const readJson = async <T>(
	path: string,
	schema: z.ZodType<T>
): Promise<T | null> => {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			return null;
		}
		throw error;
	}
	return schema.parse(JSON.parse(text));
};

/**
 * Writes JSON snapshots to one file in call order, so a slow write can never land after a newer
 * one. A failed write does not stop the next.
 */
export class JsonWriter {
	readonly #path: string;
	#tail: Promise<void> = Promise.resolve();

	constructor(path: string) {
		this.#path = path;
	}

	write(value: unknown): Promise<void> {
		const next = this.#tail
			.catch(() => undefined)
			.then(() => writeJson(this.#path, value));
		this.#tail = next;
		return next;
	}
}
