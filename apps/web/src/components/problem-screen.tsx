"use client";

import { Button } from "@ground/ui/components/button";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { GroundMark } from "@/components/ground-mark";
import {
	APP_BUILD,
	APP_VERSION,
	currentReport,
	keepProblem,
	openIssue,
} from "@/lib/problems";
import { reloadApp } from "@/lib/test-problem";

/**
 * Shown in place of the app when it cannot go on after an error. The error id
 * and the version are what a report needs to find the cause.
 */
export function ProblemScreen({
	error,
	onReport,
}: {
	error: Error;
	/** Opens the report dialog. Without it the report goes straight to GitHub. */
	onReport?: () => void;
}) {
	const [id, setId] = useState("");
	useEffect(() => {
		setId(keepProblem(error).id);
	}, [error]);
	const version = `Ground ${APP_VERSION} (${APP_BUILD})`;
	return (
		<main className="flex min-h-dvh items-center justify-center bg-background px-5 py-10 text-foreground">
			<div className="flex w-full max-w-[320px] flex-col gap-5">
				<GroundMark className="size-8" />
				<div className="flex flex-col gap-1">
					<h1 className="m-0 font-medium text-base">Ground stopped working</h1>
					<p className="m-0 text-muted-foreground text-sm">
						Your saved pages are safe. Reload to go on.
					</p>
				</div>
				<div className="flex items-center justify-between gap-3 rounded-2xl bg-muted py-2.5 pr-2.5 pl-4">
					<div className="flex min-w-0 flex-col gap-0.5">
						<span className="font-medium font-mono text-sm">
							Error {id || "\u2026"}
						</span>
						<span className="truncate text-[13px] text-muted-foreground">
							{version}
						</span>
					</div>
					<CopyButton
						className="bg-background"
						label="Copy"
						read={() => `Error ${id}, ${version}`}
					/>
				</div>
				<div className="flex gap-2">
					<Button className="tap-h" onClick={reloadApp}>
						Reload
					</Button>
					<Button
						className="tap-h"
						onClick={onReport ?? (() => openIssue(currentReport(), id))}
						variant="secondary"
					>
						Report a problem
					</Button>
				</div>
			</div>
		</main>
	);
}
