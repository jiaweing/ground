// biome-ignore-all lint/performance/noAwaitInLoops: every step waits for the one before it
/**
 * Two folders on this computer, each with its own `ground` program, that pair and sync over the
 * real network: an edit, a new page with a file, a rename and a delete while both run, then edits
 * on both sides while neither does. Prints a table with how long each took.
 * Usage: bun scripts/sync/two-folders.ts <ground binary>
 */
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	renameSync,
	rmSync,
} from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { argv, sleep, spawn } from "bun";

const ground = resolve(argv[2] ?? "");
const LIMIT_MS = 60_000;
/** An edit has to be on the other side within this time. */
const SECONDS_MS = 10_000;
const CODE = /^Code: (\S+)$/m;
const NUMBER = /^Number: (\d{3} \d{3})$/m;

const say = (line: string) => process.stdout.write(`${line}\n`);

const base = mkdtempSync(join(tmpdir(), "ground-sync-"));
const folders = { desk: join(base, "Desk"), laptop: join(base, "Laptop") };
type Side = keyof typeof folders;

const running: ReturnType<typeof run>[] = [];

/** A `ground` command with its output so far and a way to answer it. */
const run = (side: Side, ...args: string[]) => {
	const child = spawn([ground, "--dir", folders[side], ...args], {
		stderr: "pipe",
		stdin: "pipe",
		stdout: "pipe",
	});
	let output = "";
	const read = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		for await (const part of stream) {
			output += decoder.decode(part, { stream: true });
		}
	};
	Promise.all([read(child.stdout), read(child.stderr)]).catch(() => undefined);
	return {
		answer: (line: string) => {
			child.stdin.write(`${line}\n`);
			child.stdin.flush();
		},
		child,
		output: () => output,
		side,
	};
};

const fail = (what: string): never => {
	for (const { output, side } of running) {
		say(`\n${side}:\n${output()}`);
	}
	say(`\nFAILED: ${what}`);
	for (const { child } of running) {
		child.kill();
	}
	process.exit(1);
};

type Found<T> = T | false | null | undefined;

const wait = async <T>(
	what: string,
	look: () => Found<T> | Promise<Found<T>>,
	limit = LIMIT_MS
): Promise<T> => {
	const end = Date.now() + limit;
	while (Date.now() < end) {
		const found = await look();
		if (found) {
			return found;
		}
		await sleep(50);
	}
	return fail(`${what} did not happen within ${limit / 1000} s`);
};

const text = (side: Side, name: string): Promise<string> =>
	readFile(join(folders[side], name), "utf8").catch(() => "");

const start = (side: Side, ...args: string[]) => {
	const program = run(side, ...args);
	running.push(program);
	return program;
};

const stopAll = async () => {
	for (const { child } of running.splice(0)) {
		child.kill("SIGINT");
		await Promise.race([child.exited, sleep(5000)]);
		child.kill("SIGKILL");
		await child.exited;
	}
};

const timed = async (
	what: string,
	limit: number,
	work: () => Promise<unknown>
) => {
	const from = Date.now();
	await work();
	const ms = Date.now() - from;
	say(`| ${what} | ${ms} ms |`);
	if (ms > limit) {
		fail(`${what} took ${ms} ms`);
	}
};

mkdirSync(folders.desk);
mkdirSync(folders.laptop);
await writeFile(
	join(folders.desk, "Plan.md"),
	"First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n"
);
await writeFile(join(folders.laptop, "Only here.md"), "From the laptop.\n");

say(`${process.platform} ${process.arch}\n`);
say("| Step | Time |");
say("|---|---|");

const desk = start("desk", "pair");
const code = await wait("A code", () => CODE.exec(desk.output())?.[1]);
let laptop = start("laptop", "pair", code);
await timed("Both show a number", LIMIT_MS, async () => {
	const here = await wait("The number", () => NUMBER.exec(desk.output())?.[1]);
	const there = await wait(
		"The other number",
		() => NUMBER.exec(laptop.output())?.[1]
	);
	if (here !== there) {
		fail("The two numbers differ");
	}
});
desk.answer("y");
laptop.answer("y");
await timed("Paired, and each has the other's pages", LIMIT_MS, async () => {
	await wait("The desk's page on the laptop", async () =>
		(await text("laptop", "Plan.md")).includes("Third paragraph.")
	);
	await wait("The laptop's page on the desk", async () =>
		(await text("desk", "Only here.md")).includes("From the laptop.")
	);
});

await timed("An edit", SECONDS_MS, async () => {
	const before = await text("desk", "Plan.md");
	await writeFile(
		join(folders.desk, "Plan.md"),
		before.replace("Second paragraph.", "Second paragraph, edited.")
	);
	await wait("The edit", async () =>
		(await text("laptop", "Plan.md")).includes("Second paragraph, edited.")
	);
});
await timed("A new page with a file", SECONDS_MS * 2, async () => {
	mkdirSync(join(folders.laptop, "assets"), { recursive: true });
	const bytes = crypto.getRandomValues(new Uint8Array(50_000));
	await writeFile(join(folders.laptop, "assets", "photo.bin"), bytes);
	await writeFile(
		join(folders.laptop, "With a file.md"),
		"[photo.bin](assets/photo.bin)\n"
	);
	await wait("The page", () => text("desk", "With a file.md"));
	await wait("The file", async () =>
		(
			await readFile(join(folders.desk, "assets", "photo.bin")).catch(() =>
				Buffer.alloc(0)
			)
		).equals(bytes)
	);
});
await timed("A rename", SECONDS_MS, async () => {
	renameSync(
		join(folders.desk, "Plan.md"),
		join(folders.desk, "Launch plan.md")
	);
	await wait(
		"The rename",
		() =>
			existsSync(join(folders.laptop, "Launch plan.md")) &&
			!existsSync(join(folders.laptop, "Plan.md"))
	);
});
await timed("A delete", SECONDS_MS, async () => {
	rmSync(join(folders.laptop, "Only here.md"));
	await wait(
		"The delete",
		() => !existsSync(join(folders.desk, "Only here.md"))
	);
});

await stopAll();
await writeFile(
	join(folders.desk, "Launch plan.md"),
	(await text("desk", "Launch plan.md")).replace(
		"First paragraph.",
		"First paragraph, from the desk."
	)
);
await writeFile(
	join(folders.laptop, "Launch plan.md"),
	(await text("laptop", "Launch plan.md")).replace(
		"Third paragraph.",
		"Third paragraph, from the laptop."
	)
);
start("desk", "sync");
laptop = start("laptop", "sync");
await timed("Edits on both sides while apart", LIMIT_MS, async () => {
	const merged = (body: string) =>
		[
			"First paragraph, from the desk.",
			"Second paragraph, edited.",
			"Third paragraph, from the laptop.",
		].every((words) => body.includes(words));
	await wait("Both edits on the desk", async () =>
		merged(await text("desk", "Launch plan.md"))
	);
	await wait("Both edits on the laptop", async () =>
		merged(await text("laptop", "Launch plan.md"))
	);
	if (
		(await text("desk", "Launch plan.md")) !==
		(await text("laptop", "Launch plan.md"))
	) {
		fail("The two files differ");
	}
});
await stopAll();
rmSync(base, { force: true, recursive: true });
say("\nEvery step passed.");
process.exit(0);
