import { Skeleton } from "@ground/ui/components/skeleton";
import { cn } from "@ground/ui/lib/utils";
import { LoaderCircleIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { GroundMark } from "@/components/ground-mark";
import { SecondaryButton } from "@/components/secondary-button";
import {
	asideClass,
	pageColumnClass,
	type SidebarLayout,
} from "@/lib/sidebar-layout";
import { useSidebarStyle } from "@/lib/sidebar-style";
import type { WorkspaceEntry } from "@/lib/workspaces";

/** Widths of the rows that stand in for the page list, so it reads as one. */
const ROWS = ["w-28", "w-36", "w-24", "w-32", "w-40", "w-24", "w-28", "w-36"];

/** The app's frame while a workspace is read: its name, the pages found so far, and Cancel. */
export function OpeningWorkspace({
	count,
	entry,
	layout,
	onCancel,
}: {
	/** Pages found so far. */
	count: number;
	entry: WorkspaceEntry;
	layout: SidebarLayout;
	/** Null when there is nothing to go back to. */
	onCancel: (() => void) | null;
}) {
	const style = useSidebarStyle();
	const { sidebarHidden, sidebarWidth } = layout;
	return (
		<div
			className={cn(
				"flex h-svh pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]",
				style === "inset" && "md:bg-sidebar"
			)}
			data-sidebar-style={style}
			style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
		>
			{sidebarHidden ? null : (
				<aside
					aria-hidden="true"
					className={asideClass(style, false, false)}
					data-slot="sidebar"
				>
					<div className="flex items-center p-2" data-tauri-drag-region>
						<span className="flex h-7 min-w-0 items-center gap-2 pl-1 font-medium text-sm">
							<GroundMark className="size-5 shrink-0" />
							<span className="truncate">{entry.name}</span>
						</span>
					</div>
					<div className="flex flex-col px-2">
						{ROWS.map((width, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: the rows never change
							<span className="flex h-7 items-center pl-8" key={index}>
								<Skeleton className={cn("h-2.5", width)} />
							</span>
						))}
					</div>
				</aside>
			)}
			<div
				className={pageColumnClass(style, sidebarHidden)}
				data-slot="page-column"
			>
				<div className="h-11 shrink-0" data-tauri-drag-region />
				<main
					aria-busy="true"
					// On a first visit the guide's first lines are already here.
					className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-5 pb-11 [[data-first-visit]_&]:invisible"
				>
					<LoaderCircleIcon
						aria-hidden="true"
						className="size-5 animate-spin text-muted-foreground"
					/>
					<div className="flex max-w-full flex-col items-center gap-1">
						<p
							className="m-0 max-w-full truncate font-medium text-sm"
							role="status"
						>
							Opening {entry.name}
						</p>
						<p className="m-0 h-5 text-[13px] text-muted-foreground tabular-nums">
							{count > 0
								? `${count.toLocaleString()} ${count === 1 ? "page" : "pages"}`
								: null}
						</p>
					</div>
					{onCancel ? (
						<SecondaryButton onClick={onCancel}>Cancel</SecondaryButton>
					) : null}
				</main>
			</div>
		</div>
	);
}
