"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

const BUTTON =
	"tap flex size-8 shrink-0 items-center justify-center rounded-full outline-none hover:bg-accent focus-visible:bg-accent";

/** The page number, which takes another one to go to. */
function PageNumber({
	onPage,
	page,
	pages,
}: {
	onPage: (page: number) => void;
	page: number;
	pages: number;
}) {
	const [typed, setTyped] = useState<string | null>(null);
	const go = (event?: FormEvent) => {
		event?.preventDefault();
		const wanted = Number(typed);
		if (typed && Number.isInteger(wanted)) {
			onPage(Math.min(Math.max(wanted, 1), pages));
		}
		setTyped(null);
	};
	return (
		<form
			className="flex items-center gap-1.5 pr-1 pl-1 tabular-nums"
			onSubmit={go}
		>
			<input
				aria-label={`Page, of ${pages}`}
				className="h-8 rounded-full bg-muted text-center outline-none focus-visible:bg-accent"
				inputMode="numeric"
				onBlur={() => go()}
				onChange={(event) => setTyped(event.target.value)}
				onFocus={(event) => event.target.select()}
				style={{ width: `${String(pages).length + 3}ch` }}
				value={typed ?? page}
			/>
			<span className="whitespace-nowrap text-muted-foreground">
				of {pages}
			</span>
		</form>
	);
}

/**
 * The floating bar at the bottom of a file (docs/design/app-ui.md, Files): the
 * page, where the file has pages, and the zoom. The percentage goes back to
 * the size that fits.
 */
export function FileBar({
	onFit,
	onPage,
	onZoom,
	page,
	pages = 0,
	zoom,
}: {
	onFit: () => void;
	onPage?: (page: number) => void;
	onZoom: (direction: -1 | 1) => void;
	page?: number;
	pages?: number;
	/** 1 is 100%. */
	zoom: number;
}) {
	return (
		<div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
			<div
				aria-label="View"
				className="pointer-events-auto flex h-11 items-center gap-1 rounded-full bg-popover px-1.5 text-popover-foreground text-sm shadow-float"
				data-slot="file-bar"
				role="toolbar"
			>
				{page && onPage && pages > 1 ? (
					<PageNumber onPage={onPage} page={page} pages={pages} />
				) : null}
				<button
					aria-label="Zoom out"
					className={BUTTON}
					onClick={() => onZoom(-1)}
					type="button"
				>
					<MinusIcon className="size-4" />
				</button>
				<button
					aria-label="Fit to the window"
					className="tap-h h-8 w-14 rounded-full tabular-nums outline-none hover:bg-accent focus-visible:bg-accent"
					onClick={onFit}
					title="Fit to the window"
					type="button"
				>
					{Math.round(zoom * 100)}%
				</button>
				<button
					aria-label="Zoom in"
					className={BUTTON}
					onClick={() => onZoom(1)}
					type="button"
				>
					<PlusIcon className="size-4" />
				</button>
			</div>
		</div>
	);
}
