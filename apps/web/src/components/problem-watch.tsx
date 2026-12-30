"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ReportDialog } from "@/components/app-parts";
import { problems } from "@/lib/problem-parts";
import { setReportOpen, useReportOpen } from "@/lib/report-dialog";
import { TEST_HASH } from "@/lib/test-problem";

/** Collects errors until what keeps them is there, then hands over to it. */
const watch = (): (() => void) => {
	const waiting = new AbortController();
	const { signal } = waiting;
	const early: (ErrorEvent | PromiseRejectionEvent)[] = [];
	const keep = (event: ErrorEvent | PromiseRejectionEvent): void => {
		early.push(event);
	};
	window.addEventListener("error", keep, { signal });
	window.addEventListener("unhandledrejection", keep, { signal });
	let stop = () => waiting.abort();
	problems.load().then(
		({ watchProblems }) => {
			if (!signal.aborted) {
				waiting.abort();
				stop = watchProblems(early);
			}
		},
		// Without a connection the error screen still shows.
		() => undefined
	);
	return () => stop();
};

/** Keeps uncaught errors on this device, and holds the "Report a problem" dialog. */
export function ProblemWatch() {
	const open = useReportOpen();
	useEffect(watch, []);
	return <ReportDialog onOpenChange={setReportOpen} open={open} />;
}

const subscribe = (onChange: () => void): (() => void) => {
	window.addEventListener("hashchange", onChange);
	return () => window.removeEventListener("hashchange", onChange);
};

/**
 * Fails on purpose when the address ends in `#test-problem`, to check that an
 * error can be followed from the error screen to the line of code
 * (docs/plan.md, Problem reports). It touches no page.
 */
export function TestProblem() {
	const failing = useSyncExternalStore(
		subscribe,
		() => window.location.hash === TEST_HASH,
		() => false
	);
	if (failing) {
		throw new Error("A test problem, made on purpose");
	}
	return null;
}
