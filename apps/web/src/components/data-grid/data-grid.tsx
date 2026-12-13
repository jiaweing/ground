"use client";

import { clamp } from "@base-ui/utils/clamp";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useValueAsRef } from "@base-ui/utils/useValueAsRef";
import { cn } from "@ground/ui/lib/utils";
import {
	type Column,
	flexRender,
	type HeaderGroup,
	type RowData,
	type TableState,
} from "@tanstack/react-table";
import {
	defaultRangeExtractor,
	type Range,
	useVirtualizer,
	type VirtualItem,
	type Virtualizer,
} from "@tanstack/react-virtual";
import { Plus } from "lucide-react";
import * as React from "react";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridContextMenu } from "@/components/data-grid/data-grid-context-menu";
import { DataGridPasteDialog } from "@/components/data-grid/data-grid-paste-dialog";
import {
	DataGridRow,
	DataGridRowContext,
} from "@/components/data-grid/data-grid-row";
import { DataGridSearch } from "@/components/data-grid/data-grid-search";
import type { useDataGrid } from "@/hooks/use-data-grid";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { ColumnWindow } from "@/lib/data-grid-types";
import {
	getColumnBorderVisibility,
	getColumnPinningStyle,
	getHeaderSizeVar,
	getRowDisplayIndex,
	getWindowedColumns,
} from "@/lib/data-grid-utils";

const VIEWPORT_OFFSET = 1;
const COLUMN_OVERSCAN = 2;
const SCROLL_JUMP_EXIT_ROWS_PER_COMMIT = 2;

interface DataGridProps<TData extends RowData>
	extends ReturnType<typeof useDataGrid<TData>>,
		Omit<React.ComponentProps<"div">, "dir"> {
	actionBar?: React.ReactNode;
	height?: number;
	stretchColumns?: boolean;
}

export function DataGrid<TData extends RowData>({
	table,
	dataGridRef,
	headerRef,
	footerRef,
	rowMapRef,
	rowVirtualizerRef,
	columnVirtualizerRef,
	rowVirtualizerOptions,
	dataGridBodyProps,
	columnSizeVars,
	dir,
	adjustLayout,
	height = 600,
	stretchColumns = false,
	actionBar,
	onRowAdd,
	className,
	"aria-label": ariaLabel,
	"aria-labelledby": ariaLabelledBy,
	"aria-describedby": ariaDescribedBy,
	...props
}: DataGridProps<TData>) {
	return (
		<div
			data-slot="data-grid-wrapper"
			dir={dir}
			{...props}
			className={cn("relative flex w-full flex-col", className)}
		>
			{table.options.enableSearch && <DataGridSearch table={table} />}
			<DataGridContextMenu dataGridRef={dataGridRef} table={table} />
			<DataGridPasteDialog table={table} />
			<DataGridViewport
				adjustLayout={adjustLayout}
				aria-describedby={ariaDescribedBy}
				aria-label={ariaLabel}
				aria-labelledby={ariaLabelledBy}
				columnSizeVars={columnSizeVars}
				columnVirtualizerRef={columnVirtualizerRef}
				dataGridBodyProps={dataGridBodyProps}
				dataGridRef={dataGridRef}
				dir={dir}
				footerRef={footerRef}
				headerRef={headerRef}
				height={height}
				onRowAdd={onRowAdd}
				rowMapRef={rowMapRef}
				rowVirtualizerOptions={rowVirtualizerOptions}
				rowVirtualizerRef={rowVirtualizerRef}
				stretchColumns={stretchColumns}
				table={table}
			/>
			{actionBar ? (
				<DataGridActionBar actionBar={actionBar} table={table} />
			) : null}
		</div>
	);
}

interface ViewportInsets {
	end: number;
	headerHeight: number;
	start: number;
}

const EMPTY_VIEWPORT_INSETS: ViewportInsets = {
	end: 0,
	headerHeight: 0,
	start: 0,
};

type DataGridViewportProps<TData extends RowData> = Pick<
	DataGridProps<TData>,
	| "table"
	| "dataGridRef"
	| "headerRef"
	| "footerRef"
	| "rowMapRef"
	| "rowVirtualizerRef"
	| "columnVirtualizerRef"
	| "rowVirtualizerOptions"
	| "dataGridBodyProps"
	| "columnSizeVars"
	| "dir"
	| "adjustLayout"
	| "onRowAdd"
	| "aria-label"
	| "aria-labelledby"
	| "aria-describedby"
> &
	Required<Pick<DataGridProps<TData>, "height" | "stretchColumns">>;

function DataGridViewport<TData extends RowData>({
	table,
	dataGridRef,
	headerRef,
	footerRef,
	rowMapRef,
	rowVirtualizerRef,
	columnVirtualizerRef,
	rowVirtualizerOptions,
	dataGridBodyProps,
	columnSizeVars,
	dir,
	adjustLayout,
	height,
	stretchColumns,
	onRowAdd: onRowAddProp,
	"aria-label": ariaLabel,
	"aria-labelledby": ariaLabelledBy,
	"aria-describedby": ariaDescribedBy,
}: DataGridViewportProps<TData>) {
	const rows = table.getRowModel().rows;
	const rowSize = table.getRowSize();
	const readOnly = table.getIsReadOnly();
	const leafColumns = table.getAllLeafColumns();
	const visibleColumnCount = table.getVisibleLeafColumns().length;
	const headerGroups = table.getHeaderGroups();
	const startColumns = table.getStartVisibleLeafColumns();
	const centerColumns = table.getCenterVisibleLeafColumns();
	const startWidth = getColumnsWidth(startColumns);
	const centerWidth = getColumnsWidth(centerColumns);
	const endWidth = getColumnsWidth(table.getEndVisibleLeafColumns());
	const [insets, setInsets] = React.useState(EMPTY_VIEWPORT_INSETS);

	const isColumnVirtualizationEnabled =
		!stretchColumns && headerGroups.length === 1;
	const canEditCells = table.getCanEditCells();
	const hasFooter = !readOnly && !!onRowAddProp;
	const insetsKey =
		rows.length * rowSize > height
			? `overflow:${hasFooter}`
			: `${rows.length}:${rowSize}:${hasFooter}`;

	useIsoLayoutEffect(() => {
		const dataGrid = dataGridRef.current;
		if (!dataGrid) {
			return;
		}
		const header = headerRef.current;
		const footer = footerRef.current;

		const measure = () => {
			const gridRect = dataGrid.getBoundingClientRect();
			const next: ViewportInsets = {
				end:
					gridRect.bottom -
					(footer?.getBoundingClientRect().top ?? gridRect.bottom),
				headerHeight: header?.offsetHeight ?? 0,
				start:
					(header?.getBoundingClientRect().bottom ?? gridRect.top) -
					gridRect.top,
			};
			setInsets((prev) =>
				prev.start === next.start &&
				prev.end === next.end &&
				prev.headerHeight === next.headerHeight
					? prev
					: next
			);
		};

		measure();
		const observer = new ResizeObserver(measure);
		for (const element of [dataGrid, header, footer]) {
			if (element) {
				observer.observe(element);
			}
		}
		return () => observer.disconnect();
	}, [dataGridRef, headerRef, footerRef, insetsKey]);

	const isScrollJumpingRef = React.useRef(false);
	const [jumpEndCount, setJumpEndCount] = React.useState(0);

	const rowRangeExtractor = React.useCallback(
		({ startIndex, endIndex, overscan: overscanProp, count }: Range) => {
			const overscan = isScrollJumpingRef.current ? 0 : overscanProp;
			const direction = rowVirtualizerRef.current?.scrollDirection ?? null;
			const before =
				direction === "forward"
					? Math.ceil(overscan / 3)
					: direction === "backward"
						? overscan * 2 - Math.ceil(overscan / 3)
						: overscan;
			const total = getRowWindowSize({
				count,
				fallbackVisibleCount: endIndex - startIndex + 1,
				overscan,
				rowSize,
				viewportHeight: rowVirtualizerRef.current?.scrollRect?.height ?? 0,
			});
			let start = clamp(startIndex - before, 0, count - total);
			const focusedRowId = table.getFocusedCell()?.row.id;
			const focusedRowIndex =
				focusedRowId === undefined
					? -1
					: getRowDisplayIndex(table, focusedRowId);
			// Row keys assume a contiguous window, so an adjacent focused row shifts it.
			if (focusedRowIndex !== -1 && focusedRowIndex === start - 1) {
				start--;
			} else if (focusedRowIndex === start + total) {
				start++;
			}
			const indexes: number[] = [];
			if (focusedRowIndex !== -1 && focusedRowIndex < start) {
				indexes.push(focusedRowIndex);
			}
			for (let index = start; index < start + total; index++) {
				indexes.push(index);
			}
			if (focusedRowIndex >= start + total && focusedRowIndex < count) {
				indexes.push(focusedRowIndex);
			}
			return indexes;
		},
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- a new row order moves the focused row and a finished jump restores overscan, so `rows` and `jumpEndCount` re-run the extractor
		[table, rowVirtualizerRef, rowSize, rows, jumpEndCount]
	);

	const getRowKey = React.useCallback(
		(index: number) => `${index}:${rowSize}`,
		[rowSize]
	);

	const rowVirtualizer = useVirtualizer({
		...rowVirtualizerOptions,
		count: rows.length,
		estimateSize: () => rowSize,
		getItemKey: getRowKey,
		getScrollElement: () => dataGridRef.current,
		rangeExtractor: rowRangeExtractor,
		scrollPaddingEnd: insets.start + insets.end + VIEWPORT_OFFSET,
		scrollPaddingStart: VIEWPORT_OFFSET,
	});

	const centerColumnsRef = useValueAsRef(centerColumns);

	const columnRangeExtractor = React.useCallback(
		(range: Range) => {
			const indexes = defaultRangeExtractor(range);
			const activeColumnIds = [
				table.getFocusedCell()?.column.id,
				table.atoms.editingCell.get()?.columnId,
			];
			for (const columnId of activeColumnIds) {
				if (!columnId) {
					continue;
				}
				const index = centerColumnsRef.current.findIndex(
					(column) => column.id === columnId
				);
				if (index !== -1 && !indexes.includes(index)) {
					indexes.push(index);
				}
			}
			return indexes.sort((a, b) => a - b);
		},
		[table, centerColumnsRef]
	);

	const columnVirtualizer = useVirtualizer({
		count: centerColumns.length,
		enabled: isColumnVirtualizationEnabled,
		estimateSize: (index) => centerColumns[index]?.getSize() ?? 0,
		getItemKey: (index) => centerColumns[index]?.id ?? index,
		getScrollElement: () => dataGridRef.current,
		horizontal: true,
		isRtl: dir === "rtl",
		overscan: COLUMN_OVERSCAN,
		paddingStart: startWidth,
		rangeExtractor: columnRangeExtractor,
		scrollPaddingEnd: endWidth + VIEWPORT_OFFSET,
		scrollPaddingStart: startWidth + VIEWPORT_OFFSET,
	});

	const scrollOffset = rowVirtualizer.scrollOffset ?? 0;
	const committedScrollRef = React.useRef({
		isJumping: false,
		offset: scrollOffset,
	});
	const scrollDelta = Math.abs(
		scrollOffset - committedScrollRef.current.offset
	);
	const isScrolling =
		rowVirtualizer.isScrolling || columnVirtualizer.isScrolling;
	const isScrollJumping =
		rowVirtualizer.isScrolling &&
		scrollDelta >
			rowSize *
				(committedScrollRef.current.isJumping
					? SCROLL_JUMP_EXIT_ROWS_PER_COMMIT
					: rowVirtualizer.options.overscan * 2);
	const deferredIsScrolling = React.useDeferredValue(isScrolling);

	useIsoLayoutEffect(() => {
		if (isScrollJumpingRef.current && !isScrollJumping) {
			setJumpEndCount((count) => count + 1);
		}
	}, [isScrollJumping]);

	useIsoLayoutEffect(() => {
		committedScrollRef.current = {
			isJumping: isScrollJumping,
			offset: scrollOffset,
		};
		isScrollJumpingRef.current = isScrollJumping;
	});

	const columnWindowKey = isColumnVirtualizationEnabled
		? getColumnWindowKey({
				centerCount: centerColumns.length,
				centerEnd: startWidth + centerWidth,
				centerStart: startWidth,
				startCount: startColumns.length,
				virtualizer: columnVirtualizer,
			})
		: "";

	const columnWindow = React.useMemo(
		() => parseColumnWindowKey(columnWindowKey),
		[columnWindowKey]
	);

	useIsoLayoutEffect(() => {
		columnVirtualizerRef.current = columnVirtualizer;
		return () => {
			if (columnVirtualizerRef.current === columnVirtualizer) {
				columnVirtualizerRef.current = null;
			}
		};
	}, [columnVirtualizerRef, columnVirtualizer]);

	useIsoLayoutEffect(() => {
		rowVirtualizerRef.current = rowVirtualizer;
		return () => {
			if (rowVirtualizerRef.current === rowVirtualizer) {
				rowVirtualizerRef.current = null;
			}
		};
	}, [rowVirtualizerRef, rowVirtualizer]);

	useIsoLayoutEffect(() => {
		const rafId = requestAnimationFrame(() => {
			rowVirtualizer.measure();
			columnVirtualizer.measure();
		});
		return () => cancelAnimationFrame(rafId);
	}, [
		rowVirtualizer,
		columnVirtualizer,
		table.state.columnFilters,
		table.state.columnOrder,
		table.state.columnPinning,
		table.state.columnSizing,
		table.state.columnVisibility,
		table.state.sorting,
	]);

	const readOnlyColumnIds = React.useMemo(
		() =>
			new Set(
				leafColumns
					.filter((column) => !column.getCanEdit())
					.map((column) => column.id)
			),
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- `getCanEdit` reads this table capability, so it invalidates the set
		[leafColumns, canEditCells]
	);

	const headerRowCount = headerGroups.length;
	const isRowSelectionEnabled =
		table.options.enableRowSelection !== false &&
		leafColumns.some((column) => column.id === "select");

	const rowContext = React.useMemo(
		() => ({
			adjustLayout,
			headerRowCount,
			isRowSelectionEnabled,
			readOnlyColumnIds,
			rowMapRef,
			stretchColumns,
		}),
		[
			stretchColumns,
			adjustLayout,
			readOnlyColumnIds,
			rowMapRef,
			headerRowCount,
			isRowSelectionEnabled,
		]
	);

	const onRowAddRef = useValueAsRef(onRowAddProp);

	const onRowAdd = React.useCallback(
		(event: React.MouseEvent<HTMLDivElement>) => {
			void onRowAddRef.current?.(event);
		},
		[onRowAddRef]
	);

	const virtualRows = rowVirtualizer.getVirtualItems();
	const focusedRowId = table.getFocusedCell()?.row.id;
	const rowSlots = getRowSlots(virtualRows, {
		count: rows.length,
		focusedRowIndex:
			focusedRowId === undefined ? -1 : getRowDisplayIndex(table, focusedRowId),
		overscan: rowVirtualizer.options.overscan,
		rowSize,
		viewportHeight: rowVirtualizer.scrollRect?.height ?? 0,
	});

	const onDataGridContextMenu = React.useCallback(
		(event: React.MouseEvent<HTMLDivElement>) => {
			event.preventDefault();
		},
		[]
	);

	const onFooterCellKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (!onRowAddRef.current) {
				return;
			}

			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				void onRowAddRef.current(event);
			}
		},
		[onRowAddRef]
	);

	return (
		<div
			aria-colcount={visibleColumnCount}
			aria-describedby={ariaDescribedBy}
			aria-label={ariaLabel || (ariaLabelledBy ? undefined : "Data grid")}
			aria-labelledby={ariaLabelledBy || undefined}
			aria-multiselectable="true"
			aria-rowcount={rows.length + headerRowCount + (hasFooter ? 1 : 0)}
			className="relative isolate grid select-none overflow-auto overscroll-x-contain rounded-md border focus:outline-none"
			data-slot="data-grid"
			onContextMenu={onDataGridContextMenu}
			ref={dataGridRef}
			role="grid"
			style={{
				...columnSizeVars,
				maxHeight: `${height}px`,
			}}
			tabIndex={0}
		>
			<DataGridHeader
				columnWindow={columnWindow}
				headerGroups={headerGroups}
				headerRef={headerRef}
				stretchColumns={stretchColumns}
				table={table}
			/>
			<div
				data-slot="data-grid-body"
				role="rowgroup"
				{...dataGridBodyProps}
				className="relative grid"
				style={{
					...dataGridBodyProps.style,
					height: `${rowVirtualizer.getTotalSize()}px`,
				}}
			>
				<div
					className="relative h-0 data-pinned:sticky"
					data-pinned={isScrollJumping ? "" : undefined}
					data-slot="data-grid-rows"
					style={
						isScrollJumping
							? {
									top: insets.headerHeight,
									transform: `translateY(${-scrollOffset}px)`,
								}
							: undefined
					}
				>
					<DataGridRowContext value={rowContext}>
						{virtualRows.map((virtualItem) => {
							const row = rows[virtualItem.index];
							if (!row) {
								return null;
							}

							return (
								<DataGridRow
									columnWindow={columnWindow}
									isScrolling={isScrolling || deferredIsScrolling}
									key={getRowSlotKey(virtualItem.index, rowSlots)}
									leafColumns={leafColumns}
									row={row}
									virtualItem={virtualItem}
								/>
							);
						})}
					</DataGridRowContext>
				</div>
			</div>
			{hasFooter && (
				<div
					className="sticky bottom-0 z-30 grid border-t bg-background"
					data-slot="data-grid-footer"
					ref={footerRef}
					role="rowgroup"
				>
					<div
						aria-rowindex={headerRowCount + rows.length + 1}
						className="flex w-full"
						data-slot="data-grid-add-row"
						role="row"
						tabIndex={-1}
					>
						<div
							className="relative flex h-9 grow items-center bg-muted/30 transition-colors hover:bg-muted/50 focus:bg-muted/50 focus:outline-none"
							onClick={onRowAdd}
							onKeyDown={onFooterCellKeyDown}
							role="gridcell"
							style={{
								minWidth: table.getTotalSize(),
								width: table.getTotalSize(),
							}}
							tabIndex={0}
						>
							<div className="sticky inset-s-0 flex items-center gap-2 px-3 text-muted-foreground">
								<Plus className="size-3.5" />
								<span className="text-sm">Add row</span>
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}

function getColumnsWidth<TData extends RowData>(
	columns: Column<DataGridFeatures, TData>[]
) {
	let width = 0;
	for (const column of columns) {
		width += column.getSize();
	}
	return width;
}

interface RowSlots {
	anchorIndex: number | null;
	spareKey: number;
	windowLength: number;
}

function getRowWindowSize({
	viewportHeight,
	rowSize,
	overscan,
	count,
	fallbackVisibleCount,
}: {
	viewportHeight: number;
	rowSize: number;
	overscan: number;
	count: number;
	fallbackVisibleCount: number;
}) {
	const visibleCount =
		viewportHeight > 0
			? Math.ceil(viewportHeight / rowSize) + 1
			: fallbackVisibleCount;
	return Math.min(count, visibleCount + overscan * 2);
}

// Window rows are keyed by the current window length, so a scroll jump that shrinks
// the window still reuses every row. The focused row keeps a key from the full window
// size, so it stays mounted while the window shrinks around it or it gets pinned.
function getRowSlots(
	items: VirtualItem[],
	{
		focusedRowIndex,
		...windowOptions
	}: { focusedRowIndex: number } & Omit<
		Parameters<typeof getRowWindowSize>[0],
		"fallbackVisibleCount"
	>
): RowSlots {
	const first = items[0];
	const second = items[1];
	const last = items.at(-1);
	const pinnedIndex =
		first && second && last && last.index - first.index + 1 !== items.length
			? second.index - first.index > 1
				? first.index
				: last.index
			: null;
	const windowLength = Math.max(
		pinnedIndex === null ? items.length : items.length - 1,
		1
	);
	const spareKey = Math.max(
		windowLength,
		getRowWindowSize({ ...windowOptions, fallbackVisibleCount: windowLength })
	);
	const isFocusedRowMounted =
		focusedRowIndex !== -1 &&
		items.some((item) => item.index === focusedRowIndex);
	return {
		anchorIndex: pinnedIndex ?? (isFocusedRowMounted ? focusedRowIndex : null),
		spareKey,
		windowLength,
	};
}

// The window row that shares the anchor's key takes the spare one.
function getRowSlotKey(
	index: number,
	{ windowLength, spareKey, anchorIndex }: RowSlots
) {
	if (anchorIndex === null) {
		return index % windowLength;
	}
	const anchorKey = anchorIndex % spareKey;
	if (index === anchorIndex) {
		return anchorKey;
	}
	const key = index % windowLength;
	return key === anchorKey ? spareKey : key;
}

function getColumnWindowKey(params: {
	virtualizer: Virtualizer<HTMLDivElement, Element>;
	startCount: number;
	centerCount: number;
	centerStart: number;
	centerEnd: number;
}) {
	const { virtualizer, startCount, centerCount, centerStart, centerEnd } =
		params;
	const items = virtualizer.getVirtualItems();
	if (centerCount > 0 && items.length === 0) {
		return "";
	}
	let key = `${startCount}|${centerCount}|${centerStart}|${centerEnd}|`;
	for (const item of items) {
		key += `${item.index}:${item.start}:${item.end},`;
	}
	return key;
}

function parseColumnWindowKey(key: string): ColumnWindow | null {
	if (!key) {
		return null;
	}
	const [startCount, centerCount, centerStart, centerEnd, items = ""] =
		key.split("|");
	return {
		centerCount: Number(centerCount),
		centerEnd: Number(centerEnd),
		centerStart: Number(centerStart),
		items: items
			.split(",")
			.filter(Boolean)
			.map((item) => {
				const [index, start, end] = item.split(":").map(Number);
				return { end: end ?? 0, index: index ?? 0, start: start ?? 0 };
			}),
		startCount: Number(startCount),
	};
}

interface DataGridActionBarProps<TData extends RowData>
	extends Pick<DataGridProps<TData>, "table"> {
	actionBar: React.ReactNode;
}

function DataGridActionBar<TData extends RowData>({
	table,
	actionBar,
}: DataGridActionBarProps<TData>) {
	return (
		<table.Subscribe
			selector={() =>
				table.getHasRowSelection() || table.getHasCellRangeSelection()
			}
		>
			{(hasSelection) => (hasSelection ? actionBar : null)}
		</table.Subscribe>
	);
}

interface DataGridHeaderProps<TData extends RowData>
	extends Pick<DataGridProps<TData>, "table" | "headerRef">,
		Required<Pick<DataGridProps<TData>, "stretchColumns">> {
	columnWindow: ColumnWindow | null;
	headerGroups: HeaderGroup<DataGridFeatures, TData>[];
}

const DataGridHeader = React.memo(
	DataGridHeaderImpl,
	(prev, next) =>
		prev.table.atoms === next.table.atoms &&
		prev.headerGroups === next.headerGroups &&
		prev.columnWindow === next.columnWindow &&
		prev.headerRef === next.headerRef &&
		prev.stretchColumns === next.stretchColumns
) as typeof DataGridHeaderImpl;

function DataGridHeaderImpl<TData extends RowData>({
	table,
	headerRef,
	headerGroups,
	columnWindow,
	stretchColumns,
}: DataGridHeaderProps<TData>) {
	return (
		<table.Subscribe selector={selectHeaderState}>
			{({ sorting }) => (
				<div
					className="sticky top-0 z-30 grid border-b bg-background"
					data-slot="data-grid-header"
					ref={headerRef}
					role="rowgroup"
				>
					{headerGroups.map((headerGroup, rowIndex) => (
						<div
							aria-rowindex={rowIndex + 1}
							className="flex w-full overflow-x-clip"
							data-slot="data-grid-header-row"
							key={headerGroup.id}
							role="row"
							tabIndex={-1}
						>
							{getWindowedColumns(headerGroup.headers, columnWindow).map(
								(entry) => {
									if (entry.type === "spacer") {
										return (
											<div
												aria-hidden="true"
												className="shrink-0"
												key={entry.key}
												style={{ width: entry.size }}
											/>
										);
									}

									const { item: header, colIndex: columnIndex } = entry;
									const primarySort =
										sorting[0]?.id === header.column.id ? sorting[0] : null;

									const nextHeader = headerGroup.headers[columnIndex + 1];
									const isLastColumn =
										columnIndex === headerGroup.headers.length - 1;

									const { showEndBorder, showStartBorder } =
										getColumnBorderVisibility({
											column: header.column,
											nextColumn: nextHeader?.column,
										});

									const cornerClassName = cn(
										rowIndex === 0 && {
											"rounded-se-[calc(var(--radius-md)-1px)]": isLastColumn,
											"rounded-ss-[calc(var(--radius-md)-1px)]":
												columnIndex === 0,
										}
									);

									return (
										<div
											aria-colindex={columnIndex + 1}
											aria-sort={
												primarySort
													? primarySort.desc
														? "descending"
														: "ascending"
													: undefined
											}
											className={cn("group/header relative", {
												"border-e":
													showEndBorder && header.column.id !== "select",
												"border-s":
													showStartBorder && header.column.id !== "select",
												grow: stretchColumns && header.column.id !== "select",
											})}
											data-column-id={header.column.id}
											data-slot="data-grid-header-cell"
											key={header.id}
											onMouseDown={onHeaderCellMouseDown}
											role="columnheader"
											style={{
												...getColumnPinningStyle(header.column),
												width: getHeaderSizeVar(header.id),
											}}
											tabIndex={-1}
										>
											{header.isPlaceholder ? null : header.column.columnDef
													.header !== undefined &&
												typeof header.column.columnDef.header !== "string" ? (
												<div
													className={cn(
														"size-full px-3 py-1.5 group-focus-within/header:ring-1 group-focus-within/header:ring-ring group-focus-within/header:ring-inset",
														cornerClassName
													)}
												>
													{flexRender(
														header.column.columnDef.header,
														header.getContext()
													)}
												</div>
											) : (
												<DataGridColumnHeader
													className={cornerClassName}
													header={header}
													table={table}
												/>
											)}
										</div>
									);
								}
							)}
						</div>
					))}
				</div>
			)}
		</table.Subscribe>
	);
}

function selectHeaderState(state: TableState<DataGridFeatures>) {
	return {
		columnOrder: state.columnOrder,
		columnPinning: state.columnPinning,
		columnResizing: state.columnResizing,
		columnSizing: state.columnSizing,
		columnVisibility: state.columnVisibility,
		sorting: state.sorting,
	};
}

function onHeaderCellMouseDown(event: React.MouseEvent<HTMLDivElement>) {
	if (!event.currentTarget.querySelector("button, input, a[href]")) {
		event.preventDefault();
	}
}
