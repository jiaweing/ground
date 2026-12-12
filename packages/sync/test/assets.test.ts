import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blake3Hex } from "../src/bytes";
import { ASSET_CHUNK_BYTES } from "../src/constants";
import { frame } from "../src/framing";
import type { SyncAsset } from "../src/schemas";
import { type Device, Lab, pair, waitFor } from "./harness";
import { MemoryNetwork } from "./memory-transport";

const lab = new Lab();

afterEach(() => lab.stopAll());

const randomBytes = (size: number): Uint8Array<ArrayBuffer> => {
	const bytes = new Uint8Array(size);
	for (let at = 0; at < size; at += 65_536) {
		crypto.getRandomValues(bytes.subarray(at, at + 65_536));
	}
	return bytes;
};

const LARGE_SIZE = 3 * ASSET_CHUNK_BYTES + 12_345;

/** The bytes of an asset as saved in a device's workspace, or null while it is not there. */
const savedBytes = async (device: Device, hash: string) => {
	const meta = device.workspace.getAssetMeta(hash);
	return meta
		? new Uint8Array(await readFile(join(device.workspace.root, meta.path)))
		: null;
};

const partialFiles = (device: Device): Promise<string[]> =>
	readdir(join(device.syncDir, "partial")).catch(() => []);

/** Length of the `asset-data` header a sender writes before the bytes from `offset`. */
const headerBytes = (asset: SyncAsset, offset: number) =>
	frame({ asset, offset, type: "asset-data" }).length;

const streamsFrom = (network: MemoryNetwork, device: Device) =>
	network.uniStreams.filter((stream) => stream.from === device.id);

describe("assets", () => {
	test("assets on either device reach the other, byte for byte", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const before = await desk.workspace.putAsset(
			randomBytes(5000),
			"before.png"
		);
		await pair(desk, laptop);
		const live = await laptop.workspace.putAsset(
			randomBytes(70_000),
			"live.pdf"
		);
		await waitFor(
			"both assets",
			() =>
				laptop.workspace.getAssetMeta(before.hash) !== null &&
				desk.workspace.getAssetMeta(live.hash) !== null
		);
		expect(await savedBytes(laptop, before.hash)).toEqual(
			await savedBytes(desk, before.hash)
		);
		expect(await savedBytes(desk, live.hash)).toEqual(
			await savedBytes(laptop, live.hash)
		);
		expect(laptop.workspace.getAssetMeta(before.hash)?.name).toBe("before.png");
		expect(await partialFiles(laptop)).toEqual([]);
		expect(await partialFiles(desk)).toEqual([]);
	});

	test("a large asset cut off part way resumes from where it stopped", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await pair(desk, laptop);
		const bytes = randomBytes(LARGE_SIZE);
		const asset: SyncAsset = {
			hash: blake3Hex(bytes),
			name: "video.mp4",
			size: LARGE_SIZE,
		};
		const kept = ASSET_CHUNK_BYTES + 1000;
		network.cutUniStreamsAfter(headerBytes(asset, 0) + kept);
		await desk.workspace.putAsset(bytes, asset.name);

		await waitFor(
			"the asset to arrive",
			() => laptop.workspace.getAssetMeta(asset.hash) !== null
		);
		expect(await savedBytes(laptop, asset.hash)).toEqual(bytes);
		const streams = streamsFrom(network, desk);
		expect(streams).toHaveLength(2);
		// The second transfer carried only what the first did not deliver.
		expect(streams[1]?.bytes).toBe(
			headerBytes(asset, kept) + LARGE_SIZE - kept
		);
		expect(await partialFiles(laptop)).toEqual([]);
	});

	test("a partial file that is not the asset's is dropped and the asset fetched whole", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const bytes = randomBytes(LARGE_SIZE);
		const meta = await desk.workspace.putAsset(bytes, "scan.tiff");
		const asset: SyncAsset = {
			hash: meta.hash,
			name: meta.name,
			size: meta.size,
		};
		const stale = 40_000;
		await mkdir(join(laptop.syncDir, "partial"), { recursive: true });
		await writeFile(
			join(laptop.syncDir, "partial", asset.hash),
			randomBytes(stale)
		);
		await pair(desk, laptop);

		await waitFor(
			"the asset to arrive",
			() => laptop.workspace.getAssetMeta(asset.hash) !== null
		);
		expect(await savedBytes(laptop, asset.hash)).toEqual(bytes);
		const streams = streamsFrom(network, desk);
		expect(streams.map((stream) => stream.bytes)).toEqual([
			headerBytes(asset, stale) + LARGE_SIZE - stale,
			headerBytes(asset, 0) + LARGE_SIZE,
		]);
		expect(await partialFiles(laptop)).toEqual([]);
	});
});
