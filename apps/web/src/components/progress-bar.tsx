import { cn } from "@ground/ui/lib/utils";

/**
 * A 4 px rounded bar for downloads and indexing (docs/design/app-ui.md,
 * Progress): `--brand` fill on a faint ink track.
 */
export function ProgressBar({
	className,
	label,
	value,
}: {
	className?: string;
	label: string;
	/** 0 to 1. */
	value: number;
}) {
	const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
	return (
		<span
			aria-label={label}
			aria-valuemax={100}
			aria-valuemin={0}
			aria-valuenow={percent}
			className={cn(
				"block h-1 overflow-hidden rounded-full bg-foreground/10",
				className
			)}
			data-slot="progress"
			role="progressbar"
		>
			<span
				className="block h-full rounded-full bg-brand transition-[width] duration-200"
				style={{ width: `${percent}%` }}
			/>
		</span>
	);
}
