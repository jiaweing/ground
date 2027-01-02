/**
 * Checks files signed with the update key against the public key that the app has
 * (plugins.updater.pubkey in tauri.conf.json), the way the app checks them before it runs one
 * (apps/web/src-tauri/src/sync.rs). Each needs its signature beside it, as `<file>.sig`.
 * Usage: node .github/scripts/check-update-signature.mjs <tauri.conf.json> <file>...
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** What comes before the 32 bytes of an Ed25519 key in its usual (SPKI) form. */
const KEY_HEAD = Buffer.from("302a300506032b6570032100", "hex");

const decode = (text) => Buffer.from(text, "base64");
const linesOf = (text) => decode(text).toString("utf8").split("\n");

const [conf, ...files] = process.argv.slice(2);
const { pubkey } = JSON.parse(readFileSync(conf, "utf8")).plugins.updater;
const key = decode(linesOf(pubkey)[1]);
const publicKey = createPublicKey({
	format: "der",
	key: Buffer.concat([KEY_HEAD, key.subarray(10)]),
	type: "spki",
});

for (const file of files) {
	const [, line, comment, whole] = linesOf(readFileSync(`${file}.sig`, "utf8"));
	const signature = decode(line);
	const hash = createHash("blake2b512").update(readFileSync(file)).digest();
	const trusted = comment.replace("trusted comment: ", "");
	const isSigned =
		signature.subarray(0, 2).toString() === "ED" &&
		signature.subarray(2, 10).equals(key.subarray(2, 10)) &&
		verify(null, hash, publicKey, signature.subarray(10)) &&
		verify(
			null,
			Buffer.concat([signature.subarray(10), Buffer.from(trusted)]),
			publicKey,
			decode(whole)
		) &&
		trusted.split("\t").includes(`file:${basename(file)}`);
	if (!isSigned) {
		console.log(`::error::${basename(file)} is not signed with the app's key`);
		process.exit(1);
	}
	console.log(`${basename(file)}: signed (${trusted.replaceAll("\t", ", ")})`);
}
