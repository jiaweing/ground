import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { utf8 } from "../src/bytes";
import { FolderDisk } from "../src/folder-disk";

const roots: string[] = [];

const newDisk = async (): Promise<FolderDisk> => {
	const root = await mkdtemp(join(tmpdir(), "ground-disk-"));
	roots.push(root);
	return new FolderDisk(root, join(root, ".ground", "sync"));
};

afterEach(async () => {
	await Promise.all(
		roots.splice(0).map((root) => rm(root, { force: true, recursive: true }))
	);
});

describe("writing a note", () => {
	test("says how the file looks that it wrote", async () => {
		const disk = await newDisk();
		const time = new Date("2026-05-04T03:02:01Z");
		const fresh = await disk.write("A.md", utf8("One"), { seen: null, time });
		const onDisk = await disk.stat("A.md");
		expect(fresh?.mtime).toBe(onDisk?.mtime);
		expect(fresh?.size).toBe(3);
		const next = await disk.write("A.md", utf8("Three"), { seen: onDisk });
		expect(next?.mtime).toBe((await disk.stat("A.md"))?.mtime);
		expect(readFileSync(disk.absolute("A.md"), "utf8")).toBe("Three");
	});

	test("leaves a file alone that somebody changed since it was read", async () => {
		const disk = await newDisk();
		await disk.write("A.md", utf8("One"));
		const seen = await disk.stat("A.md");
		writeFileSync(disk.absolute("A.md"), "One, and more");
		const { changes } = disk;
		expect(await disk.write("A.md", utf8("Two"), { seen })).toBeNull();
		expect(await disk.write("A.md", utf8("Two"), { seen: null })).toBeNull();
		expect(readFileSync(disk.absolute("A.md"), "utf8")).toBe("One, and more");
		expect(disk.changes).toBe(changes);
		expect(readdirSync(disk.absolute(".ground/sync/writing"))).toEqual([]);
	});
});
