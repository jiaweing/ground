import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSchema } from "@ground/core/model/database";
import type { View } from "@ground/core/model/view";
import { sleep } from "bun";
import { bothOnline, Lab, pair, samePage, waitFor } from "./harness";
import { MemoryNetwork } from "./memory-transport";

const lab = new Lab();

afterEach(() => lab.stopAll());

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

const tableView: View = {
	dateProperty: null,
	endDateProperty: null,
	filter: null,
	groupBy: null,
	id: "table",
	name: "Table",
	placeProperty: null,
	properties: ["title", "status"],
	sorts: [],
	type: "table",
	widths: {},
	zoom: "month",
};

describe("two devices", () => {
	test("pages and databases made before pairing reach the other device", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const page = desk.workspace.createPage({
			text: ["Hello", "World"],
			title: "Notes",
		});
		const database = laptop.workspace.createDatabase("Tasks", schema, [
			tableView,
		]);
		const row = laptop.workspace.createPage({
			parentId: database,
			text: ["Buy milk"],
			title: "Groceries",
		});
		laptop.workspace.setProps(row, { Status: "Done" });
		await pair(desk, laptop);
		await waitFor("everything to sync", () =>
			[page, database, row].every((id) => samePage(desk, laptop, id))
		);
		expect(laptop.workspace.snapshot(page).text).toEqual(["Hello", "World"]);
		expect(desk.workspace.snapshot(database)).toMatchObject({
			meta: { kind: "database", title: "Tasks" },
			schema,
			views: [tableView],
		});
		expect(desk.workspace.snapshot(row)).toMatchObject({
			meta: { parentId: database, title: "Groceries" },
			props: { Status: "Done" },
			text: ["Buy milk"],
		});
	});

	test("live edits stream both ways", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await pair(desk, laptop);
		const page = desk.workspace.createPage({ text: ["One"], title: "Live" });
		await waitFor("the new page", () => samePage(desk, laptop, page));
		laptop.workspace.setText(page, ["One", "Two"]);
		await waitFor(
			"the laptop's edit",
			() =>
				desk.workspace.has(page) &&
				desk.workspace.snapshot(page).text.length === 2
		);
		desk.workspace.setTitle(page, "Live notes");
		await waitFor(
			"the desk's rename",
			() => laptop.workspace.snapshot(page).meta?.title === "Live notes"
		);
		expect(samePage(desk, laptop, page)).toBe(true);
	});

	test("edits made offline merge when the devices reconnect", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const page = desk.workspace.createPage({ text: ["Shared"], title: "Plan" });
		await pair(desk, laptop);
		await waitFor("the page", () => samePage(desk, laptop, page));

		network.setReachable(laptop.id, false);
		await waitFor(
			"both to go offline",
			() =>
				!(desk.engine.isOnline(laptop.id) || laptop.engine.isOnline(desk.id))
		);
		const onDesk = desk.workspace.createPage({ title: "Made on the desk" });
		const onLaptop = laptop.workspace.createPage({
			text: ["Offline"],
			title: "Made on the laptop",
		});
		desk.workspace.setText(page, ["Shared", "Desk line"]);
		laptop.workspace.setTitle(page, "Plan (laptop)");
		await sleep(100);
		expect(laptop.workspace.has(onDesk)).toBe(false);

		network.setReachable(laptop.id, true);
		await waitFor("everything to merge", () =>
			[page, onDesk, onLaptop].every((id) => samePage(desk, laptop, id))
		);
		expect(desk.workspace.snapshot(page)).toMatchObject({
			meta: { title: "Plan (laptop)" },
			text: ["Shared", "Desk line"],
		});
	});

	test("edits made while sync was stopped merge after a restart", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const page = desk.workspace.createPage({ text: ["Start"], title: "Log" });
		await pair(desk, laptop);
		await waitFor("the page", () => samePage(desk, laptop, page));

		await laptop.engine.stop();
		desk.workspace.setText(page, ["Start", "From the desk"]);
		laptop.workspace.setTitle(page, "Log book");
		const restarted = await lab.restart(laptop);
		expect(restarted.engine.deviceId).toBe(laptop.id);
		await waitFor("the restarted device", () => bothOnline(desk, restarted));
		await waitFor("the merge", () => samePage(desk, restarted, page));
		expect(desk.workspace.snapshot(page)).toMatchObject({
			meta: { title: "Log book" },
			text: ["Start", "From the desk"],
		});
	});

	test("concurrent edits to the same page keep both sides' changes", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const page = desk.workspace.createPage({
			text: ["Intro", "Body", "End"],
			title: "Draft",
		});
		await pair(desk, laptop);
		await waitFor("the page", () => samePage(desk, laptop, page));

		// Online and at the same moment, before either side hears of the other's edit.
		desk.workspace.setText(page, ["Intro (desk)", "Body", "End"]);
		laptop.workspace.setText(page, ["Intro", "Body", "End", "Laptop PS"]);
		await waitFor("the concurrent edits", () => samePage(desk, laptop, page));
		expect(desk.workspace.snapshot(page).text).toEqual([
			"Intro (desk)",
			"Body",
			"End",
			"Laptop PS",
		]);

		// Offline, both edit the same block and the props.
		network.setReachable(desk.id, false);
		await waitFor("both to go offline", () => !bothOnline(desk, laptop));
		desk.workspace.setText(page, [
			"Intro (desk)",
			"Body from desk",
			"End",
			"Laptop PS",
		]);
		desk.workspace.setProps(page, { owner: "desk" });
		laptop.workspace.setText(page, [
			"Intro (desk)",
			"Body from laptop",
			"End",
			"Laptop PS",
		]);
		laptop.workspace.setProps(page, { reviewed: 1 });
		network.setReachable(desk.id, true);
		await waitFor("the offline edits", () => samePage(desk, laptop, page));
		const merged = desk.workspace.snapshot(page);
		expect(merged.props).toEqual({ owner: "desk", reviewed: 1 });
		// Both added words to the same block: it stays one block with both, in an order both devices agree on.
		expect(merged.text).toHaveLength(4);
		expect([
			"Body from desk from laptop",
			"Body from laptop from desk",
		]).toContain(merged.text[1] as string);
		expect(merged.text[0]).toBe("Intro (desk)");
		expect(merged.text.slice(2)).toEqual(["End", "Laptop PS"]);
	});

	test("a page deleted on one device is deleted on the other and stays deleted", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const parent = desk.workspace.createPage({ title: "Old" });
		const child = desk.workspace.createPage({
			parentId: parent,
			title: "Child",
		});
		const kept = desk.workspace.createPage({ title: "Kept" });
		await pair(desk, laptop);
		await waitFor("the pages", () =>
			[parent, child, kept].every((id) => samePage(desk, laptop, id))
		);

		network.setReachable(laptop.id, false);
		desk.workspace.deletePage(parent);
		laptop.workspace.setText(parent, ["Edited while the desk deleted it"]);
		network.setReachable(laptop.id, true);
		await waitFor(
			"the delete",
			() => !(laptop.workspace.has(parent) || laptop.workspace.has(child))
		);
		await sleep(200);
		expect(desk.workspace.has(parent)).toBe(false);
		expect(desk.workspace.has(child)).toBe(false);
		expect(samePage(desk, laptop, kept)).toBe(true);
		const saved = JSON.parse(
			await readFile(join(laptop.syncDir, "tombstones.json"), "utf8")
		);
		expect(
			saved.tombstones.map((t: { docId: string }) => t.docId).sort()
		).toEqual([child, parent].sort());
	});

	test("the same page imported on both devices settles on the host's copy without losing text", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const id = "imported-page-1";
		desk.workspace.createPage({
			id,
			text: ["Same", "Desk only"],
			title: "Import",
		});
		laptop.workspace.createPage({
			id,
			text: ["Same", "Laptop only"],
			title: "Import",
		});
		await pair(desk, laptop);
		await waitFor("the page to settle", () => samePage(desk, laptop, id));
		await sleep(200);
		expect(samePage(desk, laptop, id)).toBe(true);
		expect(desk.workspace.snapshot(id)).toMatchObject({
			meta: { title: "Import" },
			text: ["Same", "Desk only", "Laptop only"],
		});
	});
});
