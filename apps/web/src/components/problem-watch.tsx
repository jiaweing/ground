"use client";

import { useEffect, useSyncExternalStore } from "react";
import { ReportDialog } from "@/components/app-parts";
import { watchProblems } from "@/lib/problems";
import { setReportOpen, useReportOpen } from "@/lib/report-dialog";
import { TEST_HASH } from "@/lib/test-problem";

/** Keeps uncaught errors on this device, and holds the "Report a problem" dialog. */
export function ProblemWatch() {
	const open = useReportOpen();
	useEffect(watchProblems, []);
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
