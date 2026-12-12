import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blake3Hex } from "../src/bytes";
import type { SyncAsset } from "../src/schemas";
import { SyncStore } from "../src/store";
import { MemoryWorkspace } from "./memory-workspace";

let workspaces: MemoryWorkspace[] = [];

afterEach(async () => {
	await Promise.all(workspaces.map((workspace) => workspace.dispose()));
	workspaces = [];
});

const SIZE = 300_000;

const randomBytes = (size: number): Uint8Array<ArrayBuffer> => {
	const bytes = new Uint8Array(size);
	for (let at = 0; at < size; at += 65_536) {
		crypto.getRandomValues(bytes.subarray(at, at + 65_536));
	}
	return bytes;
};

/** A store over a fresh workspace, with one asset's bytes already received in full. */
const received = async (bytes: Uint8Array, name = "clip.mov") => {
	const workspace = await MemoryWorkspace.create();
	workspaces.push(workspace);
	const syncDir = join(workspace.root, ".ground", "sync");
	const store = await SyncStore.open(workspace, syncDir);
	const asset: SyncAsset = { hash: blake3Hex(bytes), name, size: bytes.length };
	const partialDir = join(syncDir, "partial");
	await mkdir(partialDir, { recursive: true });
	await writeFile(join(partialDir, asset.hash), bytes);
	return { asset, partialDir, store, workspace };
};

describe("committing a received asset", () => {
	test("moves the checked partial file into attachments/ without reading it into memory", async () => {
		const bytes = randomBytes(SIZE);
		const { asset, partialDir, store, workspace } = await received(bytes);
		expect(await store.commitAsset(asset)).toBe(true);
		expect(workspace.movedIn).toEqual([asset.hash]);
		const meta = workspace.getAssetMeta(asset.hash);
		expect(meta?.path).toBe("attachments/clip.mov");
		expect(
			new Uint8Array(await readFile(join(workspace.root, meta?.path ?? "")))
		).toEqual(bytes);
		expect(await readdir(partialDir)).toEqual([]);
		store.close();
	});

	test("refuses a file whose hash does not match and keeps it out of the workspace", async () => {
		const bytes = randomBytes(SIZE);
		const { asset, partialDir, store, workspace } = await received(bytes);
		const forged = { ...asset, hash: blake3Hex(randomBytes(16)) };
		await writeFile(join(partialDir, forged.hash), bytes);
		expect(await store.commitAsset(forged)).toBe(false);
		expect(workspace.movedIn).toEqual([]);
		expect(workspace.getAssetMeta(forged.hash)).toBeNull();
		expect(await readdir(partialDir)).toEqual([asset.hash]);
		store.close();
	});

	test("refuses a file of the wrong size", async () => {
		const bytes = randomBytes(SIZE);
		const { asset, partialDir, store, workspace } = await received(bytes);
		expect(await store.commitAsset({ ...asset, size: SIZE + 1 })).toBe(false);
		expect(workspace.movedIn).toEqual([]);
		expect(await readdir(partialDir)).toEqual([]);
		store.close();
	});

	test("a peer's name goes through core's naming and stays under attachments/", async () => {
		const { asset, store, workspace } = await received(
			randomBytes(1000),
			"report #1.pdf"
		);
		await workspace.putAsset(randomBytes(10), "report 1.pdf");
		expect(await store.commitAsset(asset)).toBe(true);
		expect(workspace.getAssetMeta(asset.hash)?.path).toBe(
			"attachments/report 1 1.pdf"
		);
		store.close();
	});
});
