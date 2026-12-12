import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachmentPathFor, nameKey } from "@ground/core/files/names";
import { basename } from "@ground/core/files/paths";
import { type AssetMeta, ATTACHMENTS_DIR } from "@ground/core/model/asset";
import { type Block, isTextLeaf } from "@ground/core/model/content";
import type { DatabaseSchema } from "@ground/core/model/database";
import {
	type DocUpdateEvent,
	ORIGIN_LOCAL,
	type TreeChangeEvent,
	type Unsubscribe,
} from "@ground/core/model/events";
import { newId } from "@ground/core/model/ids";
import type { PageKind, PageMeta } from "@ground/core/model/page";
import type { View } from "@ground/core/model/view";
import { StoreError } from "@ground/core/store/types";
import { readValue, replaceValue } from "@ground/core/yjs/content";
import {
	readSchema,
	readViews,
	writeSchema,
	writeViews,
} from "@ground/core/yjs/database";
import {
	createPageDoc,
	readMeta,
	readProps,
	writeMeta,
	writeProps,
} from "@ground/core/yjs/layout";
import {
	applyUpdate,
	type Doc,
	encodeStateAsUpdate,
	encodeStateVector,
} from "yjs";
import { blake3Hex } from "../src/bytes";
import type { SyncWorkspace } from "../src/store";

type Listeners<T> = Set<(event: T) => void>;

const emit = <T>(listeners: Listeners<T>, event: T) => {
	for (const listener of listeners) {
		listener(event);
	}
};

const subscribe = <T>(
	listeners: Listeners<T>,
	listener: (event: T) => void
): Unsubscribe => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

export const paragraph = (text: string): Block => ({
	children: [{ text }],
	type: "p",
});

/** The text of each block of a page body. */
export const blockTexts = (value: Block[]): string[] =>
	value.map((block) =>
		block.children.map((node) => (isTextLeaf(node) ? node.text : "")).join("")
	);

export interface NewPage {
	id?: string;
	kind?: PageKind;
	parentId?: string | null;
	text?: string[];
	title: string;
}

/**
 * Core's store as sync sees it, kept in memory: each page is a Y.Doc in core's layout, built with
 * core's own helpers, and assets are files under `attachments/` in a temporary workspace folder.
 * Updates carry their origin into `onUpdate` the way the real store does.
 */
export class MemoryWorkspace implements SyncWorkspace {
	readonly root: string;
	readonly #docs = new Map<string, Doc>();
	readonly #assets = new Map<string, AssetMeta>();
	readonly #updates: Listeners<DocUpdateEvent> = new Set();
	readonly #tree: Listeners<TreeChangeEvent> = new Set();
	readonly #assetAdded: Listeners<AssetMeta> = new Set();
	/** Hashes of assets that came in through `putAssetFile`, in order. */
	readonly movedIn: string[] = [];

	private constructor(root: string) {
		this.root = root;
	}

	static async create(): Promise<MemoryWorkspace> {
		return new MemoryWorkspace(
			await mkdtemp(join(tmpdir(), "ground-sync-workspace-"))
		);
	}

	applyUpdate(docId: string, update: Uint8Array, origin: string): void {
		applyUpdate(this.#open(docId), update, origin);
	}

	getDoc(id: string): Doc {
		const doc = this.#docs.get(id);
		if (!doc) {
			throw new StoreError("not-found", `No page ${id}`);
		}
		return doc;
	}

	encodeState(docId: string, stateVector?: Uint8Array): Uint8Array {
		return encodeStateAsUpdate(this.getDoc(docId), stateVector);
	}

	encodeStateVector(docId: string): Uint8Array {
		return encodeStateVector(this.getDoc(docId));
	}

	listDocIds(): string[] {
		return [...this.#docs.keys()];
	}

	/** Deletes a page and its children for good, as core does. */
	deletePage(id: string): void {
		const doc = this.getDoc(id);
		const meta = readMeta(doc);
		for (const [childId, child] of this.#docs) {
			if (readMeta(child)?.parentId === id) {
				this.deletePage(childId);
			}
		}
		this.#docs.delete(id);
		doc.destroy();
		if (meta) {
			emit(this.#tree, {
				kind: "deleted",
				page: { ...meta, path: `${meta.title}.md` },
			});
		}
	}

	onUpdate(listener: (event: DocUpdateEvent) => void): Unsubscribe {
		return subscribe(this.#updates, listener);
	}

	onTreeChange(listener: (event: TreeChangeEvent) => void): Unsubscribe {
		return subscribe(this.#tree, listener);
	}

	onAsset(listener: (asset: AssetMeta) => void): Unsubscribe {
		return subscribe(this.#assetAdded, listener);
	}

	putAsset(bytes: Uint8Array, name: string): Promise<AssetMeta> {
		return this.#addAsset(
			{ hash: blake3Hex(bytes), name, size: bytes.length },
			(target) => writeFile(target, bytes)
		);
	}

	/** Moves the file in, as core does; never reads it. */
	putAssetFile(
		sourcePath: string,
		asset: Pick<AssetMeta, "hash" | "name" | "size">
	): Promise<AssetMeta> {
		this.movedIn.push(asset.hash);
		return this.#addAsset(asset, (target) => rename(sourcePath, target));
	}

	/** Core's naming rule: a safe, unique name under `attachments/`, whatever the name asked for. */
	async #addAsset(
		asset: Pick<AssetMeta, "hash" | "name" | "size">,
		write: (target: string) => Promise<void>
	): Promise<AssetMeta> {
		const existing = this.#assets.get(asset.hash);
		if (existing) {
			return existing;
		}
		const taken = new Set(
			[...this.#assets.values()].map((known) => nameKey(basename(known.path)))
		);
		const path = attachmentPathFor(asset.name, taken);
		await mkdir(join(this.root, ATTACHMENTS_DIR), { recursive: true });
		await write(join(this.root, path));
		const meta: AssetMeta = {
			hash: asset.hash,
			mime: "application/octet-stream",
			name: basename(path),
			path,
			size: asset.size,
		};
		this.#assets.set(asset.hash, meta);
		emit(this.#assetAdded, meta);
		return meta;
	}

	getAssetMeta(hash: string): AssetMeta | null {
		return this.#assets.get(hash) ?? null;
	}

	listAssets(): AssetMeta[] {
		return [...this.#assets.values()];
	}

	/** A page made on this device, with a fresh Yjs history. */
	createPage(page: NewPage): string {
		const id = page.id ?? newId();
		const doc = this.#open(id);
		const now = new Date().toISOString();
		const meta: PageMeta = {
			cover: null,
			created: now,
			favorite: false,
			icon: null,
			id,
			kind: page.kind ?? "page",
			order: null,
			parentId: page.parentId ?? null,
			template: false,
			title: page.title,
			trashedAt: null,
			updated: now,
		};
		doc.transact(() => {
			writeMeta(doc, meta, ORIGIN_LOCAL);
			replaceValue(doc, (page.text ?? []).map(paragraph), ORIGIN_LOCAL);
		}, ORIGIN_LOCAL);
		return id;
	}

	createDatabase(title: string, schema: DatabaseSchema, views: View[]) {
		const id = this.createPage({ kind: "database", title });
		const doc = this.getDoc(id);
		writeSchema(doc, schema, ORIGIN_LOCAL);
		writeViews(doc, views, ORIGIN_LOCAL);
		return id;
	}

	setText(id: string, text: string[]): void {
		replaceValue(this.getDoc(id), text.map(paragraph), ORIGIN_LOCAL);
	}

	setTitle(id: string, title: string): void {
		writeMeta(this.getDoc(id), { title }, ORIGIN_LOCAL);
	}

	setProps(id: string, props: Record<string, string | number>): void {
		writeProps(this.getDoc(id), props, ORIGIN_LOCAL);
	}

	/** Everything a page shows, for comparing two devices. */
	snapshot(id: string) {
		const doc = this.getDoc(id);
		return {
			meta: readMeta(doc),
			props: readProps(doc),
			schema: readSchema(doc),
			text: blockTexts(readValue(doc)),
			views: readViews(doc),
		};
	}

	has(id: string): boolean {
		return this.#docs.has(id);
	}

	async dispose(): Promise<void> {
		for (const doc of this.#docs.values()) {
			doc.destroy();
		}
		await rm(this.root, { force: true, recursive: true });
	}

	/** The doc, created empty when missing, as core's `applyUpdate` does. */
	#open(id: string): Doc {
		const existing = this.#docs.get(id);
		if (existing) {
			return existing;
		}
		const doc = createPageDoc(id);
		doc.on("update", (update: Uint8Array, origin: unknown) => {
			emit(this.#updates, {
				docId: id,
				origin: typeof origin === "string" ? origin : ORIGIN_LOCAL,
				update,
			});
		});
		this.#docs.set(id, doc);
		return doc;
	}
}
