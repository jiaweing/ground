import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { irohTransport } from "../src/iroh-transport";
import { Lab, pair, samePage, waitFor } from "./harness";

const lab = new Lab();

afterEach(() => lab.stopAll());

const IROH_TEST_MS = 60_000;
const ENDPOINT_ID = /^[0-9a-f]{64}$/;

/**
 * Two real iroh endpoints on this machine, over UDP, through the official Node binding. "local"
 * mode uses no relay and no discovery, so the devices pair with the QR payload, whose ticket
 * carries the host's direct addresses; a typed code needs the relays of "n0" mode to meet.
 */
describe("iroh transport", () => {
	test(
		"two devices pair by QR and sync a page and an asset",
		async () => {
			const transport = irohTransport({ mode: "local" });
			const [desk, laptop] = await lab.two(transport);
			expect(desk.id).toMatch(ENDPOINT_ID);
			// No relay in local mode: every byte goes straight between the two endpoints.
			expect(desk.engine.status().relay).toBeNull();
			expect(laptop.engine.status().relay).toBeNull();

			const page = desk.workspace.createPage({
				text: ["Sent over QUIC"],
				title: "Over iroh",
			});
			await pair(desk, laptop, true);
			await waitFor("the page", () => samePage(desk, laptop, page));

			laptop.workspace.setText(page, ["Sent over QUIC", "And back"]);
			await waitFor(
				"the laptop's edit",
				() => desk.workspace.snapshot(page).text.length === 2
			);

			const bytes = crypto.getRandomValues(new Uint8Array(60_000));
			const asset = await desk.workspace.putAsset(bytes, "photo.jpg");
			await waitFor(
				"the asset",
				() => laptop.workspace.getAssetMeta(asset.hash) !== null
			);
			const meta = laptop.workspace.getAssetMeta(asset.hash);
			const saved = await readFile(
				join(laptop.workspace.root, meta?.path ?? "")
			);
			expect(new Uint8Array(saved)).toEqual(bytes);
		},
		IROH_TEST_MS
	);
});
