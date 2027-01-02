import { isAbsolute, join, relative, resolve } from "node:path";
import { fileKindOf, fileTypeOf } from "@ground/core/files/kinds";
import { attachmentFileName, nameKey } from "@ground/core/files/names";
import {
	basename,
	isBasePath,
	isInTrash,
	isNotePath,
	isWithin,
	joinPath,
} from "@ground/core/files/paths";
import { type AssetMeta, ATTACHMENTS_DIR } from "@ground/core/model/asset";
import { type ReceivedAsset, StoreError } from "@ground/core/store/types";
import { hashFile } from "./asset-inbox";
import { MAX_ASSET_BYTES } from "./constants";
import {
	type FileStat,
	type FolderDisk,
	inOrder,
	type Walked,
} from "./folder-disk";
import type { AssetRow, FolderState } from "./folder-state";
import { wireFileName } from "./schemas";

const ANY_FILE = "application/octet-stream";

/** Attachments, and the files beside the notes that Ground opens. */
const isAsset = (path: string, { size }: FileStat): boolean =>
	size <= MAX_ASSET_BYTES &&
	!(isInTrash(path) || isNotePath(path) || isBasePath(path)) &&
	(isWithin(path, ATTACHMENTS_DIR) || fileKindOf(path) !== null);

const metaOf = ({ hash, path, size }: AssetRow): AssetMeta => ({
	hash,
	mime: fileTypeOf(path) || ANY_FILE,
	name: basename(path),
	path,
	size,
});

/** The files of a workspace that are not notes, known by the hash of their bytes. */
export class FolderAssets {
	readonly #disk: FolderDisk;
	readonly #state: FolderState;
	readonly #partial: string;
	readonly #added: (asset: AssetMeta) => void;
	readonly #byPath = new Map<string, AssetRow>();
	readonly #byHash = new Map<string, AssetRow>();
	/** Files deleted here, which a peer must not send again. */
	readonly #dropped: Map<string, string>;
	#tail: Promise<void> = Promise.resolve();
	#closed: boolean;

	constructor(
		disk: FolderDisk,
		state: FolderState,
		syncDir: string,
		added: (asset: AssetMeta) => void
	) {
		this.#disk = disk;
		this.#state = state;
		this.#partial = join(syncDir, "partial");
		this.#added = added;
		this.#closed = false;
		this.#dropped = state.dropped();
		for (const row of state.assets()) {
			this.#remember(row);
		}
	}

	list(): AssetMeta[] {
		return [...this.#byHash.values()].map(metaOf);
	}

	/** What is known of a file. One deleted here has a size below zero: it is known, and not sent. */
	get(hash: string): AssetMeta | null {
		const row = this.#byHash.get(hash);
		if (row) {
			return metaOf(row);
		}
		const name = this.#dropped.get(hash);
		return name === undefined
			? null
			: { hash, mime: ANY_FILE, name, path: name, size: -1 };
	}

	/** Takes over what a look at the folder found. Resolves to false when a file must be looked at again. */
	update(walked: Walked): Promise<boolean> {
		return this.#run(() => this.#update(walked));
	}

	/** Moves a received file to its folder. It was checked against its hash already. */
	put(source: string, asset: ReceivedAsset): Promise<AssetMeta> {
		return this.#run(() => this.#put(source, asset));
	}

	async close(): Promise<void> {
		this.#closed = true;
		await this.#tail;
	}

	#run<T>(work: () => Promise<T>): Promise<T> {
		const next = this.#tail.then(work);
		this.#tail = next.then(
			() => undefined,
			() => undefined
		);
		return next;
	}

	async #update({ files, unreadable }: Walked): Promise<boolean> {
		const removed: AssetRow[] = [];
		for (const row of [...this.#byPath.values()]) {
			const hidden = unreadable.some((dir) => isWithin(row.path, dir));
			if (!(files.has(row.path) || hidden)) {
				this.#forget(row);
				removed.push(row);
			}
		}
		let settled = true;
		await inOrder(files, async ([path, stat]) => {
			const row = this.#byPath.get(path);
			const known = row?.mtime === stat.mtime && row.size === stat.size;
			if (this.#closed || known || !isAsset(path, stat)) {
				return;
			}
			const hash = await hashFile(this.#disk.absolute(path)).catch(() => null);
			const after = await this.#disk.stat(path);
			if (!(hash && after?.mtime === stat.mtime && after.size === stat.size)) {
				settled = false;
				return;
			}
			if (row && row.hash !== hash) {
				this.#forget(row);
				removed.push(row);
			}
			this.#add({ hash, mtime: stat.mtime, path, size: stat.size });
		});
		for (const { hash, path } of removed) {
			if (!this.#byHash.has(hash)) {
				this.#dropped.set(hash, basename(path));
				this.#state.drop(hash, basename(path));
			}
		}
		return settled;
	}

	async #put(
		source: string,
		{ folder = ATTACHMENTS_DIR, hash, name }: ReceivedAsset
	): Promise<AssetMeta> {
		const inside = relative(resolve(this.#partial), resolve(source));
		if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
			throw new StoreError("invalid", "Only a received file can be moved in");
		}
		const existing = this.#byHash.get(hash);
		if (existing) {
			return metaOf(existing);
		}
		if (isNotePath(name) || isBasePath(name)) {
			throw new StoreError("invalid", "A note is not received as a file");
		}
		const taken = new Set((await this.#disk.list(folder)).map(nameKey));
		// Its own name, as links have it, unless there is another file with that name.
		const wanted = wireFileName(name);
		const path = joinPath(
			folder,
			taken.has(nameKey(wanted)) ? attachmentFileName(name, taken) : wanted
		);
		const { mtime, size } = await this.#disk.bringIn(source, path);
		const row: AssetRow = { hash, mtime, path, size };
		this.#add(row);
		return metaOf(row);
	}

	#add(row: AssetRow): void {
		const isNew = !this.#byHash.has(row.hash);
		this.#state.saveAsset(row);
		this.#dropped.delete(row.hash);
		this.#remember(row);
		if (isNew) {
			this.#added(metaOf(row));
		}
	}

	#remember(row: AssetRow): void {
		this.#byPath.set(row.path, row);
		this.#byHash.set(row.hash, row);
	}

	#forget(row: AssetRow): void {
		this.#state.removeAsset(row.path);
		this.#byPath.delete(row.path);
		if (this.#byHash.get(row.hash) === row) {
			const twin = [...this.#byPath.values()].find(
				(other) => other.hash === row.hash
			);
			if (twin) {
				this.#byHash.set(row.hash, twin);
			} else {
				this.#byHash.delete(row.hash);
			}
		}
	}
}
