// biome-ignore-all lint/a11y: a table element cannot place only the cells in view; the roles read the same, and nothing in it takes focus
"use client";

import {
	TAB,
	TAB_BAR,
	TabMark,
	TabPanes,
} from "@ground/ui/components/tab-slide";
import { useTabSlide } from "@ground/ui/hooks/use-tab-slide";
import { isPhone } from "@ground/ui/lib/phone";
import { cn } from "@ground/ui/lib/utils";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, useState } from "react";
import type { ViewerProps } from "@/components/file-view/viewer";
import type { SheetReply, SheetRequest } from "@/lib/sheet-worker";
import { columnLetters, type Sheet, type SheetRow, textOf } from "@/lib/sheets";

const ROW = 30;
/** The column of row numbers; `w-[52px]` below. */
const NUMBERS = 52;
/** Pixels of a character, to tell whether text runs out of its cell. */
const CHARACTER = 7.5;
const PADDING = 20;
/** No lines between cells: every other row is filled, as in a database. */
const BAND = ["", "bg-muted/50"];

/** A spreadsheet, sheet by sheet, with the values Excel last worked out. */
export function SheetView({ handle, name, onFail, onReady }: ViewerProps) {
	const [sheets, setSheets] = useState<Sheet[] | null>(null);
	const [shown, setShown] = useState("0");
	const tabs = useRef<HTMLDivElement>(null);
	// A sheet slides once it has no more columns on the side the finger pulls.
	const slide = useTabSlide({
		atEdge: true,
		onTab: setShown,
		phone: isPhone,
		tab: shown,
		tabs: sheets?.map((_, index) => `${index}`) ?? [],
	});

	// On phones the slide brings the tab into sight.
	useEffect(() => {
		if (!isPhone()) {
			tabs.current?.children[Number(shown)]?.scrollIntoView({
				block: "nearest",
				inline: "nearest",
			});
		}
	}, [shown]);

	useEffect(() => {
		const worker = new Worker(
			new URL("../../lib/sheet-worker.ts", import.meta.url),
			{ type: "module" }
		);
		let gone = false;
		worker.onmessage = ({ data }: MessageEvent<SheetReply>) => {
			worker.terminate();
			if (data && data.length > 0) {
				setSheets(data);
				onReady();
			} else {
				onFail();
			}
		};
		worker.onerror = onFail;
		const send = async () => {
			const bytes = await (await handle.getFile()).arrayBuffer();
			const request: SheetRequest = { bytes, name };
			worker.postMessage(request, [bytes]);
		};
		send().catch(() => {
			if (!gone) {
				onFail();
			}
		});
		return () => {
			gone = true;
			worker.terminate();
		};
	}, [handle, name, onFail, onReady]);

	if (!sheets) {
		return null;
	}
	return (
		<>
			<TabPanes fill slide={slide} tab={shown}>
				{(each) => {
					const sheet = sheets[Number(each)];
					return sheet && sheet.rows.length > 0 ? (
						<SheetGrid sheet={sheet} />
					) : (
						<p className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
							This sheet is empty.
						</p>
					);
				}}
			</TabPanes>
			{sheets.length > 1 ? (
				<div
					aria-label="Sheets"
					className={cn(
						TAB_BAR,
						"flex shrink-0 gap-1 overflow-x-auto px-2 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))]"
					)}
					ref={tabs}
					role="tablist"
				>
					{sheets.map((each, index) => (
						<button
							aria-selected={`${index}` === shown}
							className={cn(
								"tap-h h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-sm outline-none hover:bg-accent focus-visible:bg-accent",
								`${index}` === shown
									? "bg-muted font-medium max-md:bg-accent"
									: "text-muted-foreground",
								TAB
							)}
							data-tab={index}
							key={each.name}
							onClick={() => slide.to(`${index}`)}
							role="tab"
							type="button"
						>
							{each.name}
						</button>
					))}
					<TabMark className="rounded-full" mark={slide.mark} />
				</div>
			) : null}
		</>
	);
}

/** One sheet: only the rows and columns in view are on the page. */
function SheetGrid({ sheet }: { sheet: Sheet }) {
	"use no memo";
	const scroll = useRef<HTMLDivElement>(null);
	const rows = useVirtualizer({
		count: sheet.rows.length,
		estimateSize: () => ROW,
		getScrollElement: () => scroll.current,
		overscan: 12,
		paddingStart: ROW,
	});
	const columns = useVirtualizer({
		count: sheet.columns.length,
		estimateSize: (index) => sheet.columns[index]?.width ?? 0,
		getScrollElement: () => scroll.current,
		horizontal: true,
		overscan: 4,
		paddingStart: NUMBERS,
	});
	const across = columns.getVirtualItems();
	const width = columns.getTotalSize();

	return (
		<div
			className="min-h-0 flex-1 overflow-auto"
			data-slot="file-scroll"
			ref={scroll}
		>
			<div
				aria-colcount={sheet.columns.length}
				aria-label={sheet.name}
				aria-rowcount={sheet.rows.length}
				className="relative text-sm"
				role="table"
				style={{ height: rows.getTotalSize() + ROW, width }}
			>
				<div
					className="sticky top-0 z-20 bg-muted text-muted-foreground text-xs"
					role="row"
					style={{ height: ROW }}
				>
					<span className="sticky left-0 z-10 block h-full w-[52px] bg-muted" />
					{across.map((column) => (
						<span
							className="absolute top-0 flex h-full items-center justify-center"
							key={column.key}
							role="columnheader"
							style={{ left: column.start, width: column.size }}
						>
							{columnLetters(sheet.columns[column.index]?.at ?? 0)}
						</span>
					))}
				</div>
				{rows.getVirtualItems().map((item) => {
					const row = sheet.rows[item.index];
					return row ? (
						<div
							className={cn("absolute left-0", BAND[item.index % 2])}
							key={item.key}
							role="row"
							style={{ height: item.size, top: item.start, width }}
						>
							<span
								className="sticky left-0 z-10 block h-full w-[52px] bg-background text-muted-foreground text-xs tabular-nums"
								role="rowheader"
							>
								<span
									className={cn(
										"flex h-full items-center justify-center",
										BAND[item.index % 2]
									)}
								>
									{row.at}
								</span>
							</span>
							{across.map((column) => (
								<GridCell
									column={column.index}
									key={column.key}
									left={column.start}
									row={row}
									sheet={sheet}
									width={column.size}
								/>
							))}
						</div>
					) : null;
				})}
			</div>
		</div>
	);
}

function GridCell({
	column,
	left,
	row,
	sheet,
	width,
}: {
	column: number;
	left: number;
	row: SheetRow;
	sheet: Sheet;
	width: number;
}) {
	const cell = row.cells[sheet.columns[column]?.at ?? 0];
	const text = textOf(cell);
	const number = typeof cell === "object";
	const wanted = text.length * CHARACTER + PADDING;
	// Long text runs on over the empty cells after it, as it does in Excel.
	let room = width;
	for (let next = column + 1; text && !number && room < wanted; next += 1) {
		const beside = sheet.columns[next];
		if (!beside || textOf(row.cells[beside.at])) {
			break;
		}
		room += beside.width;
	}
	return (
		<span
			className={cn(
				"absolute top-0 block h-full truncate px-2.5 leading-[30px]",
				number && "text-right tabular-nums"
			)}
			role="cell"
			style={{ left, width: room }}
			title={wanted > room ? text : undefined}
		>
			{text}
		</span>
	);
}
