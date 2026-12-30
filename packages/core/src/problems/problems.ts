import { framesOf, scrub } from "./scrub";

/** An error that nothing in the app caught, kept on the device (docs/plan.md, Problem reports). */
export interface Problem {
	/** When it happened, in ms. The first time, when it happened more than once. */
	at: number;
	/** The commit the app was built from. */
	build: string;
	/** How often it happened in a row. */
	count: number;
	/** Browser, system and screen. */
	device: string;
	/** Short enough to read out loud. */
	id: string;
	message: string;
	/** What was open: the kind of screen, never a page's name. */
	screen: string;
	/** Frames in our own scripts, newest first. */
	stack: string[];
	/** The last things done before it, oldest first. */
	steps: string[];
	version: string;
}

/** Where and in what an error happened; the rest comes from the error itself. */
export type ProblemPlace = Pick<
	Problem,
	"at" | "build" | "device" | "screen" | "steps" | "version"
>;

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const KEEP_COUNT = 50;
const MAX_MESSAGE = 300;
/** No 0, 1, I, L, O or U: they are easy to mix up. */
const ID_LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const ID_LENGTH = 6;

const newId = (): string => {
	const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
	let id = "";
	for (const byte of bytes) {
		id += ID_LETTERS[byte % ID_LETTERS.length];
	}
	return id;
};

/** Name, message and stack of anything that was thrown. */
const partsOf = (error: unknown): { message: string; stack: string } => {
	if (error instanceof Error) {
		return {
			message: `${error.name}: ${error.message}`,
			stack: error.stack ?? "",
		};
	}
	if (typeof error === "string") {
		return { message: error, stack: "" };
	}
	return { message: `Not an error: ${typeof error}`, stack: "" };
};

export const problemFrom = (error: unknown, place: ProblemPlace): Problem => {
	const { message, stack } = partsOf(error);
	return {
		...place,
		count: 1,
		id: newId(),
		message: scrub(message).slice(0, MAX_MESSAGE),
		stack: framesOf(stack),
	};
};

/** The problems still worth keeping: 30 days, newest first. */
export const keptProblems = (problems: Problem[], now: number): Problem[] =>
	problems
		.filter(({ at }) => now - at < KEEP_MS && at <= now)
		.slice(0, KEEP_COUNT);

/**
 * Adds a problem to the list, newest first. The same error again raises the
 * count of the one in front, so an error in a loop does not push the rest out.
 */
export const addProblem = (
	problems: Problem[],
	problem: Problem
): { kept: Problem; problems: Problem[] } => {
	const kept = keptProblems(problems, problem.at);
	const [last, ...rest] = kept;
	if (
		last &&
		last.message === problem.message &&
		last.stack[0] === problem.stack[0] &&
		last.build === problem.build
	) {
		const again = { ...last, count: last.count + 1 };
		return { kept: again, problems: [again, ...rest] };
	}
	return { kept: problem, problems: [problem, ...kept].slice(0, KEEP_COUNT) };
};

/** One problem as text, for a report and for the desktop app's log. */
export const problemText = (problem: Problem): string =>
	[
		`Error ${problem.id}${problem.count > 1 ? ` (${problem.count} times)` : ""}, ${new Date(problem.at).toISOString()}`,
		`Ground ${problem.version} (${problem.build}), ${problem.screen}`,
		problem.message,
		...problem.stack.map((frame) => `  at ${frame}`),
		problem.steps.length > 0 ? `Before it: ${problem.steps.join(", ")}` : "",
	]
		.filter(Boolean)
		.join("\n");

const REPORT_PROBLEMS = 3;

/** What a report says about the app and its last errors. */
export const reportText = (
	place: Pick<ProblemPlace, "build" | "device" | "screen" | "version">,
	problems: Problem[]
): string => {
	const latest = problems.slice(0, REPORT_PROBLEMS).map(problemText);
	return [
		`Version: Ground ${place.version} (${place.build})`,
		`Screen: ${place.screen}`,
		`Device: ${place.device}`,
		"",
		latest.length > 0 ? latest.join("\n\n") : "No errors in the last 30 days",
	].join("\n");
};

const NEW_ISSUE = "https://github.com/jiaweing/ground/issues/new";
/** GitHub refuses a longer address. */
const MAX_REPORT = 4000;

/** A new issue on GitHub with the report filled in; the person writes what happened and sends it. */
export const issueAddress = (report: string, id?: string): string => {
	const body = [
		"What happened, and what did you expect?",
		"",
		"",
		"```text",
		report.slice(0, MAX_REPORT),
		"```",
	].join("\n");
	const params = new URLSearchParams({
		body,
		title: id ? `Error ${id}: ` : "",
	});
	return `${NEW_ISSUE}?${params}`;
};
