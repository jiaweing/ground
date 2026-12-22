"use client";

import { LoaderCircleIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { pageView } from "@/components/app-parts";
import type { PageView } from "@/components/page-view";
import { SecondaryButton } from "@/components/secondary-button";
import { usePart } from "@/lib/parts";

/** The open page. The editor is a file of its own, so the sidebar does not wait for it. */
export function PageArea(props: ComponentProps<typeof PageView>) {
	const { failed, part: Page, retry } = usePart(pageView, true);
	if (Page) {
		return <Page {...props} />;
	}
	if (failed) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center gap-4 px-5 pb-16 text-center">
				<p className="text-muted-foreground text-sm">
					The editor did not load. Check your connection.
				</p>
				<SecondaryButton onClick={retry}>Try again</SecondaryButton>
			</div>
		);
	}
	// Only seen when it takes a while, so a quick start does not flash it. Below
	// the guide's first lines on a first visit.
	return (
		<div className="fade-in flex flex-1 animate-in items-center justify-center fill-mode-both pb-16 delay-300 [[data-first-visit]_&]:items-end">
			<LoaderCircleIcon
				aria-label="Opening"
				className="size-5 animate-spin text-muted-foreground"
			/>
		</div>
	);
}
