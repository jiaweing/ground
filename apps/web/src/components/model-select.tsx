"use client";

/** Pieces shared by the model pickers in Settings > AI. */

/** "409 MB", or "1.2 GB" from a thousand megabytes up. */
export const sizeLabel = (bytes: number): string => {
	const mb = Math.round(bytes / 1_000_000);
	return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
};

/** The picked model in the closed picker: name, then the detail in muted text. */
export function ModelValue({ detail, name }: { detail: string; name: string }) {
	return (
		<span className="flex min-w-0 items-baseline gap-2">
			<span className="shrink-0">{name}</span>
			<span className="truncate text-muted-foreground text-xs">{detail}</span>
		</span>
	);
}

/** One model in the open picker: name, then the detail under it. */
export function ModelOption({
	detail,
	downloaded,
	name,
}: {
	detail: string;
	/** Downloaded but not the one in use. */
	downloaded?: boolean;
	name: string;
}) {
	return (
		<>
			<span className="flex items-center gap-2">
				{name}
				{downloaded ? (
					<span className="text-muted-foreground text-xs">Downloaded</span>
				) : null}
			</span>
			<span className="text-muted-foreground text-xs">{detail}</span>
		</>
	);
}
