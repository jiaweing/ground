"use client";

import type { DatabaseSchema, PropertyDef } from "@ground/core/model/database";
import type { TimelineZoom } from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
	type KeyboardEvent,
	memo,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { HEAD_BUTTON } from "@/components/database-dates";
import { CHIP_COLOR, optionColor, rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/pages";
import { watchDrags } from "@/lib/pointer-drag";
import {
	dateOf,
	datesFor,
	dayKey,
	firstOfMonth,
	monthName,
	monthOf,
	type Span,
	type SpanMove,
	shortDay,
	spanAfter,
	spanOf,
	today,
	weekdayName,
	weekdayOf,
	weekStart,
} from "@/lib/view-dates";
import { useViewPlace } from "@/lib/view-place";

/**
 * A timeline view (docs/design/app-ui.md, Timeline): a line per row with a
 * bar from its start to its end. A bar drags to other days, its edges change
 * one date, and the chart scrolls sideways past the titles.
 */

/** The width of a day, in px. */
const DAY_WIDTH: Record<TimelineZoom, number> = {
	month: 24,
	quarter: 6,
	week: 72,
};

const ZOOMS: { name: string; zoom: TimelineZoom }[] = [
	{ name: "Week", zoom: "week" },
	{ name: "Month", zoom: "month" },
	{ name: "Quarter", zoom: "quarter" },
];

/** Days to scroll to before the first row and after the last: ten years. */
const ROOM = 3650;
/** The furthest from today the chart goes, in days; browsers limit widths. */
const FURTHEST = 80_000;
/** The titles' column, in px, on a phone and on a wider window. */
const TITLES = { phone: 112, wide: 208 };
/** How far, in px, the chart scrolls before it is drawn again. */
const STEP = 48;
/** How much is drawn past each side of what is seen, in px. */
const MARGIN = 480;
/** The narrowest bar that has room for its title, in px. */
const TITLED = 72;

const EDGE =
	"absolute inset-y-0 z-1 w-2 cursor-ew-resize pointer-coarse:w-4 rounded-lg hover:bg-foreground/15";

const isCentre = (saved: unknown): saved is number | null =>
	saved === null || Number.isFinite(saved);

interface Dates {
	end: PropertyDef | null;
	start: PropertyDef;
}

const datesOf = (row: DatabaseRow, { end, start }: Dates) => ({
	end: end ? rowValue(row, end) : null,
	start: rowValue(row, start),
});

const spanOfRow = (row: DatabaseRow, dates: Dates): Span | null => {
	const { end, start } = datesOf(row, dates);
	return spanOf(start, end);
};

/** The first and last day of the chart. */
const rangeOf = (spans: (Span | null)[], now: number): Span => {
	let start = now;
	let end = now;
	for (const span of spans) {
		if (span) {
			start = Math.min(start, span.start);
			end = Math.max(end, span.end);
		}
	}
	return {
		end: Math.min(end + ROOM, now + FURTHEST),
		start: Math.max(start - ROOM, now - FURTHEST),
	};
};

interface HeldBar {
	bar: HTMLElement;
	days: number;
	edge: SpanMove;
	/** Where the pointer went down. */
	from: number;
	left: string;
	path: string;
	scroll: number;
	width: string;
}

/** Dragging bars and their edges inside the chart. */
const useBarDrag = (
	chart: RefObject<HTMLDivElement | null>,
	dayWidth: number,
	spans: ReadonlyMap<string, Span | null>,
	onMove: (path: string, how: SpanMove, days: number) => void
) => {
	const latest = useRef({ dayWidth, onMove, spans });
	useEffect(() => {
		latest.current = { dayWidth, onMove, spans };
	});
	useEffect(() => {
		const box = chart.current;
		if (!box) {
			return;
		}
		return watchDrags<HeldBar>(box, {
			end: (held, at) => {
				held.bar.style.left = held.left;
				held.bar.style.width = held.width;
				held.bar.removeAttribute("data-dragging");
				if (at && held.days !== 0) {
					latest.current.onMove(held.path, held.edge, held.days);
				}
			},
			move: (held, at) => {
				const { dayWidth: width, spans: all } = latest.current;
				const span = all.get(held.path);
				if (!span) {
					return;
				}
				held.days = Math.round(
					(at.x - held.from + box.scrollLeft - held.scroll) / width
				);
				const next = spanAfter(span, held.edge, held.days);
				held.bar.style.left = `${Number.parseFloat(held.left) + (next.start - span.start) * width}px`;
				held.bar.style.width = `${(next.end - next.start + 1) * width}px`;
			},
			pick: (target) => {
				const bar = target.closest<HTMLElement>("[data-bar]");
				const edge = target.closest<HTMLElement>("[data-edge]");
				return bar
					? {
							bar,
							days: 0,
							edge: (edge?.dataset.edge as SpanMove | undefined) ?? "move",
							from: 0,
							left: bar.style.left,
							path: bar.dataset.bar ?? "",
							scroll: 0,
							width: bar.style.width,
						}
					: null;
			},
			start: (held, from) => {
				held.from = from.x;
				held.scroll = box.scrollLeft;
				held.bar.setAttribute("data-dragging", "");
			},
		});
	}, [chart]);
};

interface Tick {
	day: number;
	label: string;
}

/** The days that get a number above the chart. */
const ticksOf = (from: number, to: number, zoom: TimelineZoom): Tick[] => {
	const ticks: Tick[] = [];
	const first = weekStart();
	for (let day = from; day <= to; day += 1) {
		if (zoom !== "quarter") {
			ticks.push({
				day,
				label:
					zoom === "week"
						? `${weekdayName(day)} ${dateOf(day)}`
						: String(dateOf(day)),
			});
		} else if (weekdayOf(day) === first) {
			ticks.push({ day, label: String(dateOf(day)) });
		}
	}
	return ticks;
};

const isWeekend = (day: number): boolean => weekdayOf(day) % 6 === 0;

/** The months and days above the chart, and the lines behind it. */
const Days = memo(function DaysBehind({
	dayWidth,
	from,
	now,
	start,
	titles,
	to,
	zoom,
}: {
	dayWidth: number;
	from: number;
	now: number;
	/** The first day of the chart. */
	start: number;
	titles: number;
	to: number;
	zoom: TimelineZoom;
}) {
	const at = (day: number) => (day - start) * dayWidth;
	const ticks = ticksOf(from, to, zoom);
	const months: number[] = [];
	for (let month = monthOf(from); month <= monthOf(to); month += 1) {
		months.push(month);
	}
	return (
		<>
			{months.map((month) => {
				const first = Math.max(firstOfMonth(month), start);
				return (
					<div
						className="absolute inset-y-0"
						key={month}
						style={{
							left: at(first),
							width: (firstOfMonth(month + 1) - first) * dayWidth,
						}}
					>
						<div className="absolute inset-y-0 left-0 w-px bg-foreground/8" />
						<span
							className="sticky inline-block max-w-full truncate px-1.5 text-foreground text-xs leading-6"
							style={{ left: titles }}
						>
							{monthName(month)}
						</span>
					</div>
				);
			})}
			{ticks.map(({ day, label }) => (
				<div
					className={cn(
						"absolute top-6 bottom-0 flex flex-col items-center",
						zoom !== "quarter" && isWeekend(day) && "bg-muted/60"
					)}
					key={day}
					style={{
						left: at(day),
						width: dayWidth * (zoom === "quarter" ? 7 : 1),
					}}
				>
					<span
						className={cn(
							"flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded-full px-1 text-muted-foreground text-xs tabular-nums",
							zoom === "quarter" && "self-start",
							day === now && "bg-brand font-medium text-brand-foreground"
						)}
					>
						{label}
					</span>
				</div>
			))}
			<div
				className="absolute top-11 bottom-0 w-px bg-brand"
				data-today
				style={{ left: at(now) + dayWidth / 2 }}
			/>
		</>
	);
});

const Bar = memo(function RowBar({
	color,
	left,
	onKeyMove,
	onOpenRow,
	resizes,
	row,
	span,
	titles,
	width,
}: {
	color: string;
	left: number;
	onKeyMove: (event: KeyboardEvent, path: string) => void;
	onOpenRow: (path: string) => void;
	resizes: boolean;
	row: DatabaseRow;
	span: Span;
	titles: number;
	width: number;
}) {
	const days =
		span.end === span.start
			? shortDay(span.start)
			: `${shortDay(span.start)} to ${shortDay(span.end)}`;
	return (
		<div
			className="absolute inset-y-1 pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] data-dragging:z-1 data-dragging:shadow-lg"
			data-bar={row.path}
			style={{ left, width }}
		>
			<button
				aria-label={`${row.title}, ${days}`}
				className={cn(
					"flex size-full items-center overflow-clip rounded-lg text-left text-xs outline-none transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-foreground/40 dark:hover:brightness-125",
					color
				)}
				onClick={() => onOpenRow(row.path)}
				onKeyDown={(event) => onKeyMove(event, row.path)}
				title={`${row.title}\n${days}`}
				type="button"
			>
				{width >= TITLED ? (
					<span className="sticky truncate px-2" style={{ left: titles }}>
						{row.title}
					</span>
				) : null}
			</button>
			{resizes ? (
				<>
					<span className={cn(EDGE, "left-0")} data-edge="start" />
					<span className={cn(EDGE, "right-0")} data-edge="end" />
				</>
			) : null}
		</div>
	);
});

export function DatabaseTimeline({
	end,
	onCreate,
	onOpenRow,
	onSetValues,
	onZoom,
	rows,
	schema,
	start,
	storageKey,
	zoom,
}: {
	end: PropertyDef | null;
	/** Adds a row on this day, `YYYY-MM-DD`. */
	onCreate: (day: string) => void;
	onOpenRow: (path: string) => void;
	onSetValues: (path: string, values: Record<string, string>) => void;
	onZoom: (zoom: TimelineZoom) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	start: PropertyDef;
	storageKey: string;
	zoom: TimelineZoom;
}) {
	const chart = useRef<HTMLDivElement>(null);
	const titles = usePhone() ? TITLES.phone : TITLES.wide;
	const now = today();
	const dayWidth = DAY_WIDTH[zoom];
	const spans = useMemo(
		() =>
			new Map(rows.map((row) => [row.path, spanOfRow(row, { end, start })])),
		[rows, end, start]
	);
	const range = useMemo(() => rangeOf([...spans.values()], now), [spans, now]);
	const status = schema.properties.find((p) => p.type === "status") ?? null;

	// The day in the middle is what stays put when the zoom or the window changes.
	const [saved, setSaved] = useViewPlace<number | null>(
		storageKey,
		null,
		isCentre
	);
	const centre = useRef(saved);
	const [seen, setSeen] = useState(0);
	useEffect(() => {
		const box = chart.current;
		if (!box) {
			return;
		}
		const watch = new ResizeObserver(() => setSeen(box.clientWidth - titles));
		watch.observe(box);
		return () => watch.disconnect();
	}, [titles]);
	useLayoutEffect(() => {
		const box = chart.current;
		if (box && seen > 0) {
			// Today starts a quarter of the way in: what comes next has more room.
			centre.current ??= now + seen / 4 / dayWidth;
			box.scrollLeft = (centre.current - range.start) * dayWidth - seen / 2;
		}
	}, [seen, dayWidth, range.start, now]);

	const onScroll = () => {
		const box = chart.current;
		if (box && seen > 0) {
			const day = range.start + (box.scrollLeft + seen / 2) / dayWidth;
			centre.current = day;
			if (saved === null || Math.abs(day - saved) * dayWidth >= STEP) {
				setSaved(Math.round(day * 10) / 10);
			}
		}
	};
	const scrollTo = (left: number) =>
		chart.current?.scrollTo({
			behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
				? "auto"
				: "smooth",
			left,
		});
	const page = (way: number) =>
		scrollTo((chart.current?.scrollLeft ?? 0) + way * seen * 0.8);
	const showDay = (day: number) =>
		scrollTo((day - range.start) * dayWidth - seen / 4);

	const move = useCallback(
		(path: string, how: SpanMove, days: number) => {
			const row = rows.find((item) => item.path === path);
			const span = spans.get(path);
			if (!(row && span)) {
				return;
			}
			const dates = datesFor(
				datesOf(row, { end, start }),
				spanAfter(span, how, days)
			);
			const values: Record<string, string> = {};
			if (dates.start) {
				values[start.name] = dates.start;
			}
			if (dates.end && end) {
				values[end.name] = dates.end;
			}
			if (Object.keys(values).length > 0) {
				onSetValues(path, values);
			}
		},
		[rows, spans, end, start, onSetValues]
	);
	useBarDrag(chart, dayWidth, spans, move);

	const onKeyMove = useCallback(
		(event: KeyboardEvent, path: string) => {
			const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
			if (way && event.shiftKey) {
				event.preventDefault();
				move(path, event.altKey && end ? "end" : "move", way);
			}
		},
		[move, end]
	);

	const middle = saved ?? now + seen / 4 / dayWidth;
	const reach = seen / 2 / dayWidth;
	const margin = MARGIN / dayWidth;
	const from = Math.max(range.start, Math.floor(middle - reach - margin));
	const to = Math.min(range.end, Math.ceil(middle + reach + margin));
	/** Where a row's bar is when it is out of sight: before, after, or 0. */
	const sideOf = (span: Span): number => {
		if (span.end + 1 < middle - reach) {
			return -1;
		}
		return span.start > middle + reach ? 1 : 0;
	};

	return (
		<div className="mb-6 flex flex-col gap-1">
			<div className="flex h-9 items-center gap-0.5">
				<div className="flex rounded-xl bg-muted/60 p-0.5">
					{ZOOMS.map((item) => (
						<button
							aria-pressed={item.zoom === zoom}
							className={cn(
								"h-7 rounded-lg px-2.5 text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:bg-accent",
								item.zoom === zoom && "bg-accent text-foreground"
							)}
							key={item.zoom}
							onClick={() => onZoom(item.zoom)}
							type="button"
						>
							{item.name}
						</button>
					))}
				</div>
				<span className="flex-1" />
				<button
					aria-label="Earlier"
					className={HEAD_BUTTON}
					onClick={() => page(-1)}
					type="button"
				>
					<ChevronLeft className="size-4" />
				</button>
				<button
					className={HEAD_BUTTON}
					onClick={() => showDay(now)}
					type="button"
				>
					Today
				</button>
				<button
					aria-label="Later"
					className={HEAD_BUTTON}
					onClick={() => page(1)}
					type="button"
				>
					<ChevronRight className="size-4" />
				</button>
			</div>
			<div
				className="relative overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]"
				data-timeline={zoom}
				onScroll={onScroll}
				ref={chart}
			>
				<div
					className="relative flex flex-col pt-12"
					style={{
						width: titles + (range.end - range.start + 1) * dayWidth,
					}}
				>
					<div className="absolute inset-y-0 right-0" style={{ left: titles }}>
						{seen > 0 ? (
							<Days
								dayWidth={dayWidth}
								from={from}
								now={now}
								start={range.start}
								titles={titles}
								to={to}
								zoom={zoom}
							/>
						) : null}
					</div>
					<div className="pointer-events-none absolute inset-y-0 left-0 z-2 w-full">
						<div
							className="sticky left-0 h-full bg-background"
							style={{ width: titles }}
						/>
					</div>
					{rows.map((row) => {
						const span = spans.get(row.path) ?? null;
						const side = span ? sideOf(span) : 0;
						const value = status ? rowValue(row, status) : null;
						const color =
							status && typeof value === "string" && value
								? CHIP_COLOR[optionColor(status, value)]
								: "bg-accent text-foreground";
						return (
							<div className="relative flex h-9" key={row.path}>
								<button
									className="sticky left-0 z-3 shrink-0 truncate rounded-lg px-2 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
									onClick={() => onOpenRow(row.path)}
									style={{ width: titles }}
									title={row.title}
									type="button"
								>
									{row.title}
								</button>
								<div className="relative min-w-0 flex-1">
									{span ? (
										<Bar
											color={color}
											left={(span.start - range.start) * dayWidth}
											onKeyMove={onKeyMove}
											onOpenRow={onOpenRow}
											resizes={end !== null}
											row={row}
											span={span}
											titles={titles}
											width={(span.end - span.start + 1) * dayWidth}
										/>
									) : (
										<button
											aria-label={`${row.title} has no date. Set it.`}
											className="absolute inset-0 rounded-lg text-left text-muted-foreground text-xs outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
											onClick={(event) => {
												const { left } =
													event.currentTarget.getBoundingClientRect();
												// The keyboard clicks nowhere: then it is today.
												const day =
													event.detail === 0
														? now
														: range.start +
															Math.floor((event.clientX - left) / dayWidth);
												onSetValues(row.path, { [start.name]: dayKey(day) });
											}}
											type="button"
										>
											<span
												className="sticky inline-block px-2"
												style={{ left: titles }}
											>
												No date. Click a day to set it.
											</span>
										</button>
									)}
									{span && side !== 0 ? (
										<button
											aria-label={`Show ${row.title} on the timeline`}
											className="sticky z-1 my-1 flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
											onClick={() => showDay(span.start)}
											style={{
												left: side < 0 ? titles + 4 : titles + seen - 32,
											}}
											type="button"
										>
											{side < 0 ? (
												<ChevronLeft className="size-4" />
											) : (
												<ChevronRight className="size-4" />
											)}
										</button>
									) : null}
								</div>
							</div>
						);
					})}
				</div>
			</div>
			<Button
				className="justify-start self-start text-muted-foreground"
				onClick={() => onCreate(dayKey(now))}
				size="sm"
				variant="ghost"
			>
				<Plus />
				New
			</Button>
			<p className="px-2 text-muted-foreground text-xs tabular-nums">
				{rows.length === 1 ? "1 row" : `${rows.length} rows`}
			</p>
		</div>
	);
}
