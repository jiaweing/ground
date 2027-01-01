"use client";

import { Button } from "@ground/ui/components/button";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { isComputerApp } from "@/lib/desktop-folder";
import { currentReport, openIssue, readLog } from "@/lib/problems";

/**
 * Report a problem: shows what a report says before anything leaves the
 * device, then opens a new GitHub issue with it filled in. The desktop app can
 * also copy its log, to paste into the issue.
 */
export function ReportDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const [report, setReport] = useState("");
	useEffect(() => {
		if (open) {
			setReport(currentReport());
		}
	}, [open]);
	return (
		<Dialog
			className="md:w-[520px]"
			description="Open a GitHub issue with the version, the device and the last errors"
			onOpenChange={onOpenChange}
			open={open}
			title="Report a problem"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">Report a problem</h2>
				<DialogClose
					aria-label="Close report"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5">
				<p className="m-0 text-muted-foreground text-sm">
					This opens a public issue on GitHub with the details below. Say what
					happened there, then send it. Your pages and their names are not in
					it.
				</p>
				<pre className="m-0 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-muted p-4 font-mono text-[13px] leading-5">
					{report}
				</pre>
				<div
					className="flex flex-wrap items-center justify-end gap-2"
					data-phone-drawer="footer"
				>
					<CopyButton label="Copy details" read={() => report} />
					{isComputerApp() ? (
						<CopyButton label="Copy app log" read={readLog} />
					) : null}
					<Button className="tap-h" onClick={() => openIssue(report)} size="sm">
						Open on GitHub
					</Button>
				</div>
			</div>
		</Dialog>
	);
}
