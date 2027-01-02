import { createReadStream } from "node:fs";
import { type FileHandle, mkdir, open, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { toHex } from "./bytes";
import { prepareSyncDir } from "./files";
import type { SyncAsset } from "./schemas";

const PARTIAL_DIR_MODE = 0o700;
const PARTIAL_FILE_MODE = 0o600;

const sizeOf = async (path: string): Promise<number> => {
	try {
		return (await stat(path)).size;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			return 0;
		}
		throw error;
	}
};

/** The BLAKE3 hash of a file, read in pieces. */
export const hashFile = async (path: string): Promise<string> => {
	const hasher = blake3.create();
	for await (const chunk of createReadStream(path)) {
		hasher.update(chunk as Uint8Array);
	}
	return toHex(hasher.digest());
};

/** Appends to one partial file; closing it keeps what was written for the next attempt. */
export interface PartialWriter {
	close: () => Promise<void>;
	write: (chunk: Uint8Array) => Promise<void>;
}

/**
 * Assets on their way in, as `.ground/sync/partial/<hash>`. A transfer that breaks off keeps what
 * arrived, and the next one asks the peer for the rest only. One transfer at a time per hash,
 * whichever peer it comes from, so two never append to the same file.
 */
export class AssetInbox {
	readonly #syncDir: string;
	readonly #dir: string;
	/** Hashes taken by a transfer, with whoever waits for it to let go. */
	readonly #claimed = new Map<string, (() => void)[]>();

	constructor(syncDir: string) {
		this.#syncDir = syncDir;
		this.#dir = join(syncDir, "partial");
	}

	/** Takes the hash for one transfer; false while another transfer has it. */
	claim(hash: string): boolean {
		if (this.#claimed.has(hash)) {
			return false;
		}
		this.#claimed.set(hash, []);
		return true;
	}

	release(hash: string): void {
		const waiters = this.#claimed.get(hash) ?? [];
		this.#claimed.delete(hash);
		for (const wake of waiters) {
			wake();
		}
	}

	/** Resolves once the transfer holding the hash lets it go, at once when none holds it. */
	released(hash: string): Promise<void> {
		const waiters = this.#claimed.get(hash);
		if (!waiters) {
			return Promise.resolve();
		}
		return new Promise((resolve) => waiters.push(resolve));
	}

	/** Bytes already here from earlier transfers; a partial file longer than the asset is dropped. */
	async received(asset: SyncAsset): Promise<number> {
		const size = await sizeOf(this.#path(asset.hash));
		if (size > asset.size) {
			await this.discard(asset.hash);
			return 0;
		}
		return size;
	}

	/** Opens the partial file to append at `offset`, which must be exactly what it holds. */
	async append(hash: string, offset: number): Promise<PartialWriter> {
		await prepareSyncDir(this.#syncDir);
		await mkdir(this.#dir, { mode: PARTIAL_DIR_MODE, recursive: true });
		const path = this.#path(hash);
		if ((await sizeOf(path)) !== offset) {
			throw new Error("The partial asset does not match the offset");
		}
		const handle: FileHandle = await open(path, "a", PARTIAL_FILE_MODE);
		return {
			close: () => handle.close(),
			write: async (chunk) => {
				await handle.write(chunk);
			},
		};
	}

	/**
	 * The partial file's path once every byte is here and matches the asset's size and BLAKE3
	 * hash, checked by streaming it, never by reading it whole. A mismatch drops the file. The
	 * caller holds the hash's claim, so nothing appends to the file after the check.
	 */
	async complete(asset: SyncAsset): Promise<string | null> {
		const path = this.#path(asset.hash);
		const whole =
			(await sizeOf(path)) === asset.size &&
			(await hashFile(path)) === asset.hash;
		if (!whole) {
			await this.discard(asset.hash);
			return null;
		}
		return path;
	}

	discard(hash: string): Promise<void> {
		return rm(this.#path(hash), { force: true });
	}

	#path(hash: string): string {
		return join(this.#dir, hash);
	}
}
