import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSchema } from "@ground/core/model/database";
import { readValue } from "@ground/core/yjs/content";
import { readMeta } from "@ground/core/yjs/layout";
import { sleep } from "bun";
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs";
import { blake3Hex, utf8 } from "../src/bytes";
import { SyncEngine } from "../src/engine";
import { noteIntoDoc } from "../src/folder-page";
import { FolderBusyError, FolderState } from "../src/folder-state";
import { type FolderTiming, FolderWorkspace } from "../src/folder-workspace";
import type { KeyVault } from "../src/identity";
import type { SyncTransport } from "../src/transport";
import { FAST_TIMING, Lab, memoryVault, pair, waitFor } from "./harness";
import { MemoryNetwork } from "./memory-transport";

const FAST_FOLDER: FolderTiming = {
	goneMs: 60,
	pollMs: 100,
	retryMs: 60,
	settleMs: 10,
	twinMs: 300,
};
/** Long enough for a change to have reached the other side, if it were to. */
const QUIET_MS = 600;

/** A folder of notes on one device, kept in sync. */
interface FolderDevice {
	engine: SyncEngine;
	id: string;
	root: string;
	transport: SyncTransport;
	vault: KeyVault;
	workspace: FolderWorkspace;
}

setDefaultTimeout(30_000);

const lab = new Lab();
const started: FolderDevice[] = [];
const roots: string[] = [];

const newRoot = async (): Promise<string> => {
	const root = await mkdtemp(join(tmpdir(), "ground-folder-"));
	roots.push(root);
	return root;
};

const write = (root: string, path: string, text: string | Uint8Array) => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
};

const has = (root: string, path: string) => existsSync(join(root, path));

const read = (root: string, path: string) =>
	has(root, path) ? readFileSync(join(root, path), "utf8") : "";

const edit = (root: string, path: string, from: string, to: string) => {
	const text = read(root, path);
	expect(text).toContain(from);
	writeFileSync(join(root, path), text.replace(from, to));
};

/** Every note in a folder, by path, without what Ground keeps for itself. */
const notesIn = (root: string): string[] =>
	readdirSync(root, { encoding: "utf8", recursive: true })
		.map((path) => path.replaceAll("\\", "/"))
		.filter((path) => path.endsWith(".md") && !path.startsWith(".ground"))
		.sort();

const start = async (
	transport: SyncTransport,
	root: string,
	vault = memoryVault()
): Promise<FolderDevice> => {
	const workspace = await FolderWorkspace.open({ root, timing: FAST_FOLDER });
	const engine = await SyncEngine.start({
		syncDir: join(root, ".ground", "sync"),
		timing: FAST_TIMING,
		transport,
		vault,
		workspace,
	});
	const device = {
		engine,
		id: engine.deviceId,
		root,
		transport,
		vault,
		workspace,
	};
	started.push(device);
	return device;
};

const stop = async (device: FolderDevice): Promise<void> => {
	started.splice(started.indexOf(device), 1);
	await device.engine.stop();
	await device.workspace.close();
};

type Files = Record<string, string>;
type Step = (root: string) => void;

/** Two paired devices, each with its own notes from before. */
const two = async (desk: Files, laptop: Files = {}) => {
	const network = new MemoryNetwork();
	const folders = [await newRoot(), await newRoot()] as const;
	for (const [at, files] of [desk, laptop].entries()) {
		for (const [path, text] of Object.entries(files)) {
			write(folders[at] ?? "", path, text);
		}
	}
	const left = await start(network.transport, folders[0]);
	const right = await start(network.transport, folders[1]);
	await pair(left, right);
	return { desk: left, laptop: right, network };
};

const arrives = (root: string, path: string, text = "") =>
	waitFor(`${path} with "${text}"`, () => {
		const now = read(root, path);
		return has(root, path) && now.includes(text);
	});

const leaves = (root: string, path: string) =>
	waitFor(`${path} to go`, () => !has(root, path));

afterEach(async () => {
	await lab.stopAll();
	await Promise.all([...started].map(stop));
	await Promise.all(
		roots.splice(0).map((root) => rm(root, { force: true, recursive: true }))
	);
});

/** What the doc of the note at `path` says, as text. */
const readValueText = ({ workspace }: FolderDevice, path: string): string => {
	const title = path.split("/").at(-1)?.replace(".md", "");
	const id = workspace
		.listDocIds()
		.find((each) => readMeta(workspace.getDoc(each))?.title === title);
	return id ? JSON.stringify(readValue(workspace.getDoc(id))) : "";
};

describe("two folders", () => {
	test("notes from before pairing reach the other folder", async () => {
		const text = "Hello\n\n* World\n";
		const { desk, laptop } = await two(
			{
				"Notes.md": text,
				"Notes/Sub.md": "A subpage\n",
				"Plain/Inner.md": "In a folder\n",
			},
			{ "Laptop.md": "From the laptop\n" }
		);
		await arrives(laptop.root, "Notes.md", "Hello");
		await arrives(laptop.root, "Notes/Sub.md", "A subpage");
		await arrives(laptop.root, "Plain/Inner.md", "In a folder");
		await arrives(desk.root, "Laptop.md", "From the laptop");
		expect(has(laptop.root, "Plain.md")).toBe(false);
		// Notes that only sync out are left exactly as they were typed.
		expect(read(desk.root, "Notes.md")).toBe(text);
	});

	test("the same folder on both devices becomes one", async () => {
		const { desk, laptop } = await two(
			{ "Folder/Same.md": "Shared line\n\nFrom the desk\n" },
			{ "Folder/Same.md": "Shared line\n\nFrom the laptop\n" }
		);
		await arrives(desk.root, "Folder/Same.md", "From the laptop");
		await arrives(laptop.root, "Folder/Same.md", "From the desk");
		await waitFor(
			"one text",
			() =>
				readValueText(desk, "Folder/Same.md") ===
				readValueText(laptop, "Folder/Same.md")
		);
		expect(notesIn(desk.root)).toEqual(["Folder/Same.md"]);
		expect(notesIn(laptop.root)).toEqual(["Folder/Same.md"]);
		expect(read(desk.root, "Folder/Same.md").split("Shared line").length).toBe(
			2
		);
	});

	test("edits go both ways, and only what changed is written", async () => {
		const { desk, laptop } = await two({
			"Page.md": "---\n# mine\nMood: good\n---\n\nFirst\n\nSecond\n",
		});
		await arrives(laptop.root, "Page.md", "Second");
		edit(desk.root, "Page.md", "First", "First, changed");
		await arrives(laptop.root, "Page.md", "First, changed");
		edit(laptop.root, "Page.md", "Second", "Second, changed");
		await arrives(desk.root, "Page.md", "Second, changed");
		edit(laptop.root, "Page.md", "good", "great");
		await arrives(desk.root, "Page.md", "Mood: great");
		expect(read(desk.root, "Page.md")).toContain("# mine");
		expect(read(desk.root, "Page.md")).toContain("First, changed");
	});

	test("edits made offline on both sides merge", async () => {
		const { desk, laptop, network } = await two({
			"Page.md": "One two three\n\nAnother line\n",
		});
		await arrives(laptop.root, "Page.md", "Another line");
		network.setReachable(desk.id, false);
		edit(desk.root, "Page.md", "One", "Zero one");
		edit(laptop.root, "Page.md", "three", "three four");
		edit(laptop.root, "Page.md", "Another line", "Another line\n\nNew line");
		await sleep(QUIET_MS);
		network.setReachable(desk.id, true);
		await Promise.all(
			[desk.root, laptop.root].map(async (root) => {
				await arrives(root, "Page.md", "Zero one two three four");
				await arrives(root, "Page.md", "New line");
			})
		);
	});

	test("the same title on both devices gives two notes", async () => {
		const { desk, laptop, network } = await two({ "Start.md": "Start\n" });
		await arrives(laptop.root, "Start.md");
		network.setReachable(desk.id, false);
		write(desk.root, "Ideas.md", "From the desk\n");
		write(laptop.root, "Ideas.md", "From the laptop\n");
		await sleep(QUIET_MS);
		network.setReachable(desk.id, true);
		const wanted = ["Ideas 1.md", "Ideas.md", "Start.md"];
		await waitFor("both notes on both", () =>
			[desk.root, laptop.root].every(
				(root) => notesIn(root).join() === wanted.join()
			)
		);
		await waitFor("the same note under the same name", () =>
			wanted.every((path) => {
				const [left, right] = [desk, laptop].map(({ root }) =>
					read(root, path).includes("From the desk")
				);
				return left === right;
			})
		);
		const all = wanted.map((path) => read(desk.root, path)).join("");
		expect(all).toContain("From the desk");
		expect(all).toContain("From the laptop");
	});
});

describe("moving", () => {
	test("a renamed note takes its subpages along", async () => {
		const { desk, laptop } = await two({
			"Old.md": "The page\n",
			"Old/Sub.md": "The subpage\n",
			"Old/Sub/Deep.md": "The deepest\n",
		});
		await arrives(laptop.root, "Old/Sub/Deep.md");
		renameSync(join(desk.root, "Old.md"), join(desk.root, "New.md"));
		renameSync(join(desk.root, "Old"), join(desk.root, "New"));
		await arrives(laptop.root, "New.md", "The page");
		await arrives(laptop.root, "New/Sub/Deep.md", "The deepest");
		await leaves(laptop.root, "Old");
		expect(notesIn(laptop.root)).toEqual([
			"New.md",
			"New/Sub.md",
			"New/Sub/Deep.md",
		]);
	});

	test("a note moved into another one's folder, and back", async () => {
		const { desk, laptop } = await two({
			"Child.md": "Child\n",
			"Parent.md": "Parent\n",
		});
		await arrives(laptop.root, "Child.md");
		await arrives(laptop.root, "Parent.md");
		mkdirSync(join(desk.root, "Parent"));
		renameSync(
			join(desk.root, "Child.md"),
			join(desk.root, "Parent", "Child.md")
		);
		await arrives(laptop.root, "Parent/Child.md", "Child");
		await leaves(laptop.root, "Child.md");
		renameSync(
			join(laptop.root, "Parent", "Child.md"),
			join(laptop.root, "Child.md")
		);
		await arrives(desk.root, "Child.md", "Child");
		await leaves(desk.root, "Parent/Child.md");
	});

	test("a renamed folder without a note of its own", async () => {
		const { desk, laptop } = await two({
			"Work/One.md": "One\n",
			"Work/Two.md": "Two\n",
		});
		await arrives(laptop.root, "Work/One.md");
		await arrives(laptop.root, "Work/Two.md");
		renameSync(join(desk.root, "Work"), join(desk.root, "Jobs"));
		await arrives(laptop.root, "Jobs/One.md", "One");
		await arrives(laptop.root, "Jobs/Two.md", "Two");
		await leaves(laptop.root, "Work");
	});

	test("into the trash and out of it", async () => {
		const { desk, laptop } = await two({
			"Keep.md": "Keep\n",
			"Page.md": "Page\n",
			"Page/Sub.md": "Sub\n",
		});
		await arrives(laptop.root, "Page/Sub.md");
		mkdirSync(join(desk.root, ".trash"));
		renameSync(join(desk.root, "Page.md"), join(desk.root, ".trash/Page.md"));
		renameSync(join(desk.root, "Page"), join(desk.root, ".trash/Page"));
		await arrives(laptop.root, ".trash/Page.md", "Page");
		await arrives(laptop.root, ".trash/Page/Sub.md", "Sub");
		await leaves(laptop.root, "Page.md");
		renameSync(join(laptop.root, ".trash/Page"), join(laptop.root, "Page"));
		renameSync(
			join(laptop.root, ".trash/Page.md"),
			join(laptop.root, "Page.md")
		);
		await arrives(desk.root, "Page.md", "Page");
		await arrives(desk.root, "Page/Sub.md", "Sub");
		await leaves(desk.root, ".trash/Page.md");
	});

	test("the folder of a note moves first, and the note a while later", async () => {
		const { desk, laptop } = await two({
			".trash/Page.md": "Page\n",
			".trash/Page/Sub.md": "Sub\n",
			"Keep.md": "Keep\n",
		});
		await arrives(laptop.root, ".trash/Page.md", "Page");
		await arrives(laptop.root, ".trash/Page/Sub.md", "Sub");
		renameSync(join(laptop.root, ".trash/Page"), join(laptop.root, "Page"));
		await arrives(desk.root, "Page/Sub.md", "Sub");
		renameSync(
			join(laptop.root, ".trash/Page.md"),
			join(laptop.root, "Page.md")
		);
		await arrives(desk.root, "Page.md", "Page");
		await sleep(QUIET_MS);
		const notes = ["Keep.md", "Page.md", "Page/Sub.md"];
		expect(notesIn(desk.root)).toEqual(notes);
		expect(notesIn(laptop.root)).toEqual(notes);
		expect(desk.workspace.listDocIds()).toHaveLength(3);
	});
});

describe("a look in the middle of a move", () => {
	/** Time between the two looks, long enough to move something in it. */
	const LOOK_MS = 400;

	/** Runs the two halves of a move with a look between them, and returns the pages before and after. */
	const halfway = async (files: Files, first: Step, second: Step) => {
		const root = await newRoot();
		for (const [path, text] of Object.entries(files)) {
			write(root, path, text);
		}
		const timing = { ...FAST_FOLDER, goneMs: LOOK_MS };
		const workspace = await FolderWorkspace.open({
			root,
			timing,
			watch: false,
		});
		const before = workspace.listDocIds().sort();
		const heard = new Set<string>();
		workspace.onUpdate(({ docId }) => heard.add(docId));
		first(root);
		const look = workspace.flush();
		await sleep(LOOK_MS / 2);
		second(root);
		await look;
		await workspace.flush();
		const after = workspace.listDocIds().sort();
		await workspace.close();
		return { after, before, heard: [...heard] };
	};

	test("a note and its folder stay the pages they were", async () => {
		const { after, before, heard } = await halfway(
			{ "Keep.md": "Keep\n", "Page.md": "Page\n", "Page/Sub.md": "Sub\n" },
			(root) => {
				mkdirSync(join(root, ".trash"));
				renameSync(join(root, "Page.md"), join(root, ".trash/Page.md"));
			},
			(root) => renameSync(join(root, "Page"), join(root, ".trash/Page"))
		);
		expect(after).toEqual(before);
		expect(heard.filter((id) => !before.includes(id))).toEqual([]);
	});

	test("a folder that a peer deleted is not made again for what it holds", async () => {
		const root = await newRoot();
		write(root, "Page/Sub.md", "Sub\n");
		const workspace = await FolderWorkspace.open({
			root,
			timing: FAST_FOLDER,
			watch: false,
		});
		const kindOf = (id: string) => readMeta(workspace.getDoc(id))?.kind;
		const ids = workspace.listDocIds();
		const folder = ids.find((id) => kindOf(id) === "folder") ?? "";
		const note = ids.filter((id) => id !== folder);
		const heard: string[] = [];
		workspace.onUpdate(({ docId }) => heard.push(docId));
		workspace.deletePage(folder);
		await workspace.flush();
		expect(workspace.listDocIds()).toEqual(note);
		expect(heard).toEqual([]);
		expect(read(root, "Page/Sub.md")).toBe("Sub\n");
		// A new note in it needs the folder again.
		write(root, "Page/New.md", "New\n");
		await workspace.flush();
		expect(workspace.listDocIds().map(kindOf).sort()).toEqual([
			"folder",
			"page",
			"page",
		]);
		await workspace.close();
	});

	test("a note that is copied and then removed has moved", async () => {
		const { after, before, heard } = await halfway(
			{ "Keep.md": "Keep\n", "Page.md": "Page\n" },
			(root) => cpSync(join(root, "Page.md"), join(root, "Moved.md")),
			(root) => rmSync(join(root, "Page.md"))
		);
		expect(after).toEqual(before);
		expect(heard.filter((id) => !before.includes(id))).toEqual([]);
	});
});

describe("deleting and copying", () => {
	test("a deleted note goes to the trash of the other device", async () => {
		const { desk, laptop } = await two({
			"Keep.md": "Keep\n",
			"Page.md": "Page\n",
		});
		await arrives(laptop.root, "Page.md");
		rmSync(join(desk.root, "Page.md"));
		await leaves(laptop.root, "Page.md");
		await arrives(laptop.root, ".trash/Page.md", "Page");
		await sleep(QUIET_MS);
		expect(notesIn(desk.root)).toEqual(["Keep.md"]);
		expect(desk.workspace.listDocIds()).toHaveLength(1);
		expect(laptop.workspace.listDocIds()).toHaveLength(1);
	});

	test("a note deleted from the trash is gone on both", async () => {
		const { desk, laptop } = await two({
			".trash/Page.md": "Page\n",
			"Keep.md": "Keep\n",
		});
		await arrives(laptop.root, ".trash/Page.md");
		rmSync(join(desk.root, ".trash/Page.md"));
		await leaves(laptop.root, ".trash/Page.md");
	});

	test("a copied note with the same id becomes a page of its own", async () => {
		const { desk, laptop } = await two({
			"Page.md": "---\nid: pagewithitsownid\n---\n\nText\n",
		});
		await arrives(laptop.root, "Page.md", "Text");
		cpSync(join(desk.root, "Page.md"), join(desk.root, "Copy.md"));
		await arrives(laptop.root, "Copy.md", "Text");
		edit(desk.root, "Copy.md", "Text", "Only the copy");
		await arrives(laptop.root, "Copy.md", "Only the copy");
		expect(read(laptop.root, "Page.md")).not.toContain("Only the copy");
		expect(desk.workspace.listDocIds()).toHaveLength(2);
	});
});

describe("other files", () => {
	test("attachments sync, and deleted ones do not come back", async () => {
		const { desk, laptop } = await two({ "Page.md": "Page\n" });
		const bytes = crypto.getRandomValues(new Uint8Array(200_000));
		write(desk.root, "attachments/photo.png", bytes);
		await waitFor("the picture", () =>
			has(laptop.root, "attachments/photo.png")
		);
		expect(
			new Uint8Array(readFileSync(join(laptop.root, "attachments/photo.png")))
		).toEqual(bytes);
		rmSync(join(laptop.root, "attachments/photo.png"));
		await sleep(QUIET_MS);
		expect(has(laptop.root, "attachments/photo.png")).toBe(false);
	});

	test("a picture beside the notes keeps its folder and name", async () => {
		const { desk, laptop } = await two({ "Page.md": "Page\n" });
		const bytes = crypto.getRandomValues(new Uint8Array(1000));
		write(laptop.root, "Trips/photos/Map.PNG", bytes.slice(1));
		await waitFor("the other picture", () =>
			has(desk.root, "Trips/photos/Map.PNG")
		);
		write(desk.root, "Trips/photos/Beach.JPG", bytes);
		write(desk.root, "Top.png", bytes.slice(2));
		await waitFor(
			"the pictures",
			() =>
				has(laptop.root, "Trips/photos/Beach.JPG") &&
				has(laptop.root, "Top.png")
		);
		expect(
			new Uint8Array(readFileSync(join(laptop.root, "Trips/photos/Beach.JPG")))
		).toEqual(bytes);
		expect(has(laptop.root, "attachments")).toBe(false);
	});

	test("a database made elsewhere becomes a note with its rows", async () => {
		const network = new MemoryNetwork();
		const phone = await lab.start(network.transport, "Phone");
		const desk = await start(network.transport, await newRoot());
		const schema: DatabaseSchema = {
			properties: [
				{ id: "title", name: "Name", type: "title" },
				{
					id: "status",
					name: "Status",
					options: [{ color: "green", id: "done", name: "Done" }],
					type: "select",
				},
			],
		};
		const tasks = phone.workspace.createDatabase("Tasks", schema, []);
		const row = phone.workspace.createPage({
			parentId: tasks,
			text: ["Buy milk"],
			title: "Groceries",
		});
		phone.workspace.setProps(row, { Status: "Done" });
		await pair(desk, phone);
		await arrives(desk.root, "Tasks.md", "database:");
		await arrives(desk.root, "Tasks/Groceries.md", "Status: Done");
		edit(desk.root, "Tasks/Groceries.md", "Buy milk", "Buy oat milk");
		await waitFor("the phone to have it", () =>
			phone.workspace.snapshot(row).text.includes("Buy oat milk")
		);
		expect(phone.workspace.snapshot(tasks).schema).toEqual(schema);
	});
});

describe("when something is wrong", () => {
	test("a mistake in the properties holds a note back", async () => {
		const { desk, laptop } = await two({
			"Page.md": "---\nMood: good\n---\n\nText\n",
		});
		await arrives(laptop.root, "Page.md", "Text");
		const broken = "---\nMood: [good\n---\n\nText\n";
		write(desk.root, "Page.md", broken);
		await waitFor(
			"the problem",
			() => desk.workspace.status().problems[0]?.path === "Page.md"
		);
		const { changes } = desk.workspace.status();
		edit(laptop.root, "Page.md", "Text", "Text from the laptop");
		await sleep(QUIET_MS);
		expect(read(desk.root, "Page.md")).toBe(broken);
		expect(desk.workspace.status().changes).toBe(changes);
		expect(desk.workspace.status().pending).toBe(1);
		write(desk.root, "Page.md", broken.replace("[good", "great"));
		await arrives(desk.root, "Page.md", "Text from the laptop");
		await waitFor(
			"the app to hear of it",
			() => desk.workspace.status().changes > changes
		);
		await arrives(laptop.root, "Page.md", "Mood: great");
		expect(desk.workspace.status()).toEqual({
			changes: expect.any(Number),
			paused: false,
			pending: 0,
			problems: [],
		});
	});

	test("notes that are all away at once are not deleted", async () => {
		const notes = { "A.md": "A\n", "B.md": "B\n", "C.md": "C\n" };
		const { desk, laptop } = await two(notes);
		const names = Object.keys(notes);
		await waitFor("all notes", () =>
			names.every((name) => has(laptop.root, name))
		);
		const away = await newRoot();
		for (const name of names) {
			renameSync(join(desk.root, name), join(away, name));
		}
		await waitFor("the pause", () => desk.workspace.status().paused);
		edit(laptop.root, "A.md", "A", "A from the laptop");
		await sleep(QUIET_MS);
		expect(notesIn(laptop.root)).toEqual(names);
		expect(notesIn(desk.root)).toEqual([]);
		for (const name of names) {
			renameSync(join(away, name), join(desk.root, name));
		}
		await arrives(desk.root, "A.md", "A from the laptop");
		expect(desk.workspace.status().paused).toBe(false);
	});

	test("changes made while sync was off are taken in", async () => {
		const { desk, laptop } = await two({
			"Edited.md": "Before\n",
			"Moved.md": "Moved\n",
			"Removed.md": "Removed\n",
		});
		await waitFor("all notes", () => notesIn(laptop.root).length === 3);
		await stop(desk);
		edit(desk.root, "Edited.md", "Before", "After");
		renameSync(join(desk.root, "Moved.md"), join(desk.root, "Renamed.md"));
		rmSync(join(desk.root, "Removed.md"));
		write(desk.root, "New.md", "New\n");
		edit(laptop.root, "Edited.md", "Before", "Before, on the laptop");
		await sleep(QUIET_MS);
		await start(desk.transport, desk.root, desk.vault);
		await arrives(laptop.root, "Renamed.md", "Moved");
		await arrives(laptop.root, "New.md", "New");
		await arrives(laptop.root, "Edited.md", "After");
		await arrives(desk.root, "Edited.md", "on the laptop");
		await leaves(laptop.root, "Removed.md");
		await leaves(laptop.root, "Moved.md");
	});
});

describe("one folder", () => {
	const openAlone = (root: string) =>
		FolderWorkspace.open({ root, timing: FAST_FOLDER, watch: false });

	test("only one program syncs it at a time", async () => {
		const root = await newRoot();
		const first = await openAlone(root);
		await expect(openAlone(root)).rejects.toBeInstanceOf(FolderBusyError);
		await first.close();
		const second = await openAlone(root);
		await second.close();
	});

	test("opening it twice changes nothing", async () => {
		const root = await newRoot();
		const text = "---\nid: pagewithitsownid\n---\n\n*  Odd   text\r\n";
		write(root, "Page.md", text);
		write(root, "Folder/Other.md", "Other\n");
		const first = await openAlone(root);
		const ids = first.listDocIds().sort();
		const states = ids.map((id) => blake3Hex(first.encodeState(id)));
		expect(ids).toHaveLength(3);
		await first.close();
		const second = await openAlone(root);
		expect(second.listDocIds().sort()).toEqual(ids);
		expect(ids.map((id) => blake3Hex(second.encodeState(id)))).toEqual(states);
		expect(read(root, "Page.md")).toBe(text);
		await second.close();
	});

	test.each([true, false])(
		"a write cut off by a crash, with the file written: %p",
		async (isWritten) => {
			const root = await newRoot();
			write(root, "Page.md", "Old words\n");
			const first = await openAlone(root);
			const id = first.listDocIds()[0] ?? "";
			await first.close();
			// What a flush does up to the crash: it announces the write, then moves the file in place.
			const state = FolderState.open(join(root, ".ground/sync/state.db"));
			const [record] = state.records();
			const doc = new Doc();
			applyUpdate(doc, state.stateOf(id) ?? new Uint8Array());
			if (!record) {
				throw new Error("The page is not in the state file");
			}
			const text = "New words\n";
			noteIntoDoc(doc, text, {
				formerTitle: "Page",
				id,
				path: "Page.md",
				stat: { born: 0, mtime: Date.now(), size: text.length },
			});
			state.stage(record, encodeStateAsUpdate(doc), blake3Hex(utf8(text)));
			state.close();
			if (isWritten) {
				write(root, "Page.md", text);
			}
			const second = await openAlone(root);
			const wanted = isWritten ? "New words" : "Old words";
			const value = JSON.stringify(readValue(second.getDoc(id)));
			expect(value).toContain(wanted);
			expect(value.split("words").length).toBe(2);
			expect(read(root, "Page.md")).toBe(`${wanted}\n`);
			expect(second.status().pending).toBe(0);
			await second.close();
		}
	);
});
