"use client";

import type { useTabSlide } from "@ground/ui/hooks/use-tab-slide";
import { cn } from "@ground/ui/lib/utils";
import type { ReactNode, RefObject } from "react";

/**
 * The two parts of tabs that slide on a phone (docs/design/app-ui.md, Touch).
 * The bar takes `TAB_BAR`, each tab `TAB` and `data-tab`, and the bar's last
 * child is the `TabMark`. At rest and on a wide screen they look as before.
 */
export const TAB_BAR = "group/tabs relative isolate";

/** The mark takes over the active tab's fill at once, so nothing may fade. */
export const TAB =
	"group-data-sliding/tabs:bg-transparent! max-md:transition-none";

export function TabMark({
	className,
	mark,
}: {
	/** The corners of a tab. */
	className: string;
	mark: RefObject<HTMLElement | null>;
}) {
	return (
		<span
			aria-hidden
			className={cn(
				"pointer-events-none invisible absolute -z-10 bg-accent group-data-sliding/tabs:visible",
				className
			)}
			data-fit
			ref={mark}
		/>
	);
}

/** What the tabs show: the open pane, and the one beside it while it moves. */
export function TabPanes<T extends string>({
	children,
	className,
	fill = false,
	slide,
	tab,
}: {
	children: (tab: T) => ReactNode;
	/** Of the frame: how far it reaches past the content, to the screen's sides. */
	className?: string;
	/** The panes take the height that is left and scroll by themselves. */
	fill?: boolean;
	slide: Pick<ReturnType<typeof useTabSlide<T>>, "frame" | "panes">;
	tab: T;
}) {
	const column = fill && "flex min-h-0 flex-1 flex-col";
	return (
		<div
			className={cn(
				"max-md:[touch-action:pan-y_pinch-zoom]",
				column,
				className
			)}
			ref={slide.frame}
		>
			<div className={cn(column)}>
				{slide.panes.map((each) => (
					<div
						className={cn(
							fill ? cn(column, "h-full") : "flow-root",
							each !== tab && "absolute top-0 w-full"
						)}
						data-pane={each}
						key={each}
					>
						{children(each)}
					</div>
				))}
			</div>
		</div>
	);
}
