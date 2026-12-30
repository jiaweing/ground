"use client";

import { type ComponentType, lazy, Suspense } from "react";
import { reloadApp } from "@/lib/test-problem";

interface ProblemPageProps {
	error: Error;
	onReport?: () => void;
}

/** For when the error screen cannot be fetched. It needs no other file. */
function PlainScreen() {
	return (
		<main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background text-foreground">
			<h1 className="m-0 font-medium text-base">Ground stopped working</h1>
			<button
				className="tap-h h-8 rounded-full bg-primary px-3 font-medium text-primary-foreground text-sm"
				onClick={reloadApp}
				type="button"
			>
				Reload
			</button>
		</main>
	);
}

const ProblemScreen = lazy<ComponentType<ProblemPageProps>>(() =>
	import("@/components/problem-screen").then(
		(file) => ({ default: file.ProblemScreen }),
		() => ({ default: PlainScreen })
	)
);

/**
 * Holds the error screen. The first load carries this file twice, for both
 * error pages of Next.js, so it stays small and imports no other component.
 */
export function ProblemPage(props: ProblemPageProps) {
	return (
		<Suspense>
			<ProblemScreen {...props} />
		</Suspense>
	);
}
