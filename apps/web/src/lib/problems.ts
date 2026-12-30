"use client";

import {
	addProblem,
	issueAddress,
	keptProblems,
	type Problem,
	type ProblemPlace,
	problemFrom,
	problemText,
	reportText,
} from "@ground/core/problems/problems";
import { scrub } from "@ground/core/problems/scrub";
import { invoke, isComputerApp, isDesktop } from "@/lib/desktop-folder";
import { openLink } from "@/lib/help";

/**
 * Errors that nothing caught, kept on this device for 30 days so a report can
 * say what happened (docs/plan.md, Problem reports). Nothing is sent: the
 * person opens the report and posts it. Private text is taken out first
 * (packages/core/src/problems/scrub.ts).
 */

const KEY = "ground:problems";

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
export const APP_BUILD = process.env.NEXT_PUBLIC_APP_BUILD ?? "dev";

const readProblems = (): Problem[] => {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(saved) ? keptProblems(saved, Date.now()) : [];
	} catch {
		return [];
	}
};

const saveProblems = (problems: Problem[]): void => {
	try {
		localStorage.setItem(KEY, JSON.stringify(problems));
	} catch {
		// Storage is full or off: the error still shows and goes to the log.
	}
};

const MAX_STEPS = 12;
const steps: string[] = [];

const addStep = (step: string): void => {
	steps.push(step);
	if (steps.length > MAX_STEPS) {
		steps.shift();
	}
};

/**
 * The app's own words on buttons. Only these are written down: any other
 * label can hold the name of a page.
 */
const OWN_LABELS = new Set([
	"Ask AI",
	"Export",
	"Getting started",
	"Import Markdown",
	"Import from Notion",
	"New page",
	"Open pages",
	"Page actions",
	"Page content",
	"Page title",
	"Search",
	"Settings",
	"Trash",
]);

const CONTROL = "button, a, input, textarea, [role], [data-slot]";

/** What was pressed: its kind, and its label only when it is one of the app's own. */
const controlName = (target: EventTarget | null): string => {
	const control = target instanceof Element ? target.closest(CONTROL) : null;
	if (!control) {
		return "the page";
	}
	const label =
		control.getAttribute("aria-label") ?? control.textContent?.trim() ?? "";
	if (OWN_LABELS.has(label)) {
		return label;
	}
	const kind =
		control.getAttribute("role") ??
		control.getAttribute("data-slot") ??
		control.localName;
	return `a ${kind}`;
};

const onClick = (event: MouseEvent): void =>
	addStep(`click ${controlName(event.target)}`);

const LETTER = /^[a-z\d,./\\]$/i;

/** Shortcuts only. Plain keys are text. */
const onKeyDown = (event: KeyboardEvent): void => {
	const shortcut = event.ctrlKey || event.metaKey;
	if (shortcut && !event.repeat && LETTER.test(event.key)) {
		addStep(`press Ctrl or Cmd ${event.key.toUpperCase()}`);
	}
};

const SCREENS: [selector: string, screen: string][] = [
	['[data-slot="dialog"]', "a dialog"],
	['[aria-label="Page content"]', "a page"],
	['[data-slot="data-grid"]', "a database"],
];

const screenName = (): string => {
	const open = SCREENS.find(([selector]) => document.querySelector(selector));
	return open?.[1] ?? "the workspace";
};

const BROWSERS: [pattern: RegExp, name: string][] = [
	[/Edg\/(\d+)/, "Edge"],
	[/Firefox\/(\d+)/, "Firefox"],
	[/Chrome\/(\d+)/, "Chrome"],
	[/Version\/(\d+).*Safari/, "Safari"],
];

const SYSTEMS: [pattern: RegExp, name: string][] = [
	[/iPhone|iPad/, "iOS"],
	[/Android/, "Android"],
	[/Windows/, "Windows"],
	[/Mac OS X/, "macOS"],
	[/Linux/, "Linux"],
];

const appKind = (): string => {
	if (isComputerApp()) {
		return "Desktop app";
	}
	return isDesktop() ? "Phone app" : "Browser";
};

/** Such as "Browser, Chrome 143 on Windows, 1440 x 900". */
const deviceName = (): string => {
	const agent = navigator.userAgent;
	let browser = "Unknown browser";
	for (const [pattern, name] of BROWSERS) {
		const match = pattern.exec(agent);
		if (match) {
			browser = `${name} ${match[1]}`;
			break;
		}
	}
	const system = SYSTEMS.find(([pattern]) => pattern.test(agent));
	const size = `${window.innerWidth} x ${window.innerHeight}`;
	return `${appKind()}, ${browser} on ${system?.[1] ?? "another system"}, ${size}`;
};

const placeNow = (): ProblemPlace => ({
	at: Date.now(),
	build: APP_BUILD,
	device: deviceName(),
	screen: screenName(),
	steps: [...steps],
	version: APP_VERSION,
});

/** One error can come in twice: from the window and from the error screen. */
const seen = new WeakMap<object, Problem>();

/** Keeps an error on this device, and in the desktop app's log. */
export const keepProblem = (error: unknown): Problem => {
	const known =
		typeof error === "object" && error ? seen.get(error) : undefined;
	if (known) {
		return known;
	}
	const { kept, problems } = addProblem(
		readProblems(),
		problemFrom(error, placeNow())
	);
	saveProblems(problems);
	if (typeof error === "object" && error) {
		seen.set(error, kept);
	}
	if (isDesktop()) {
		invoke("problem_note", { text: problemText(kept) }).catch(() => undefined);
	}
	return kept;
};

/** The browser says this when a size changes twice in a frame. Nothing is wrong. */
const HARMLESS = /^ResizeObserver loop/;

const onError = (event: ErrorEvent): void => {
	if (!HARMLESS.test(event.message)) {
		keepProblem(event.error ?? event.message);
	}
};

const onRejection = (event: PromiseRejectionEvent): void => {
	// Stopped on purpose, such as an answer from Ask AI.
	const stopped =
		event.reason instanceof Error && event.reason.name === "AbortError";
	if (!stopped) {
		keepProblem(event.reason);
	}
};

/** Watches for errors until the returned function runs. `early` came in before this file did. */
export const watchProblems = (
	early: readonly (ErrorEvent | PromiseRejectionEvent)[]
): (() => void) => {
	for (const event of early) {
		if (event instanceof ErrorEvent) {
			onError(event);
		} else {
			onRejection(event);
		}
	}
	const controller = new AbortController();
	const { signal } = controller;
	window.addEventListener("error", onError, { signal });
	window.addEventListener("unhandledrejection", onRejection, { signal });
	const first = { capture: true, passive: true, signal };
	window.addEventListener("click", onClick, first);
	window.addEventListener("keydown", onKeyDown, first);
	return () => controller.abort();
};

/** What a report says right now: version, device and the last errors. */
export const currentReport = (): string =>
	reportText(placeNow(), readProblems());

/** Opens a new issue on GitHub with the report filled in. Nothing is posted yet. */
export const openIssue = (report: string, id?: string): void =>
	openLink(issueAddress(report, id));

/** The desktop app's log, without private text, to paste into a report. */
export const readLog = async (): Promise<string> =>
	scrub(await invoke<string>("problem_log"));
