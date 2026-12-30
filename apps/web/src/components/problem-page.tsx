"use client";

import { Button } from "@ground/ui/components/button";
import { usePart } from "@/lib/parts";
import { problemScreen } from "@/lib/problem-parts";
import { reloadApp } from "@/lib/test-problem";

/** Holds the error screen, and a plain one when that cannot be fetched. */
export function ProblemPage({
	error,
	onReport,
}: {
	error: Error;
	onReport?: () => void;
}) {
	const { failed, part: ProblemScreen } = usePart(problemScreen, true);
	if (ProblemScreen) {
		return <ProblemScreen error={error} onReport={onReport} />;
	}
	return failed ? (
		<main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background text-foreground">
			<h1 className="m-0 font-medium text-base">Ground stopped working</h1>
			<Button className="tap-h" onClick={reloadApp}>
				Reload
			</Button>
		</main>
	) : null;
}
