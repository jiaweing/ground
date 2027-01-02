import { cn } from "@ground/ui/lib/utils";
import type { ComponentProps } from "react";

/** The download button's width in px. */
export const WIDE = 192;

export const BUTTON =
	"tap-h relative isolate inline-flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-full font-medium text-sm outline-none transition-colors duration-200 disabled:pointer-events-none disabled:opacity-50";

export const LOOK = {
	primary:
		"bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:bg-primary/90",
	secondary:
		"bg-foreground/5 text-foreground hover:bg-foreground/10 focus-visible:bg-foreground/10",
} as const;

/**
 * The download button (download-button.tsx) before anyone presses it, without
 * the animation library that moves it. A page that has to open fast shows this
 * one until the real one has loaded.
 */
export function DownloadButtonStill({
	className,
	variant = "secondary",
	...rest
}: Omit<ComponentProps<"button">, "children" | "type"> & {
	variant?: keyof typeof LOOK;
}) {
	return (
		<button
			className={cn(BUTTON, LOOK[variant], className)}
			style={{ width: WIDE }}
			type="button"
			{...rest}
		>
			<span className="flex items-center justify-center gap-2 whitespace-nowrap">
				<svg
					aria-hidden="true"
					className="size-4 shrink-0 overflow-hidden"
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={2}
					viewBox="0 0 24 24"
				>
					<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
					<path d="M12 3v11" />
					<path d="M7.5 9.5L12 14l4.5-4.5" />
				</svg>
				Download
			</span>
		</button>
	);
}
