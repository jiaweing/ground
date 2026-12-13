"use client";

import { useMergedRefs } from "@base-ui/utils/useMergedRefs";
import { cn } from "@ground/ui/lib/utils";
import {
	type Cell,
	type CellSelectionBounds,
	type Column,
	type ColumnPinningPosition,
	flexRender,
	type Row,
	type RowData,
	Subscribe,
	type Table,
	type TableState,
} from "@tanstack/react-table";
import type { VirtualItem } from "@tanstack/react-virtual";
import * as React from "react";
import { DataGridDataCell } from "@/components/data-grid/data-grid-data-cell";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type {
	CellPresence,
	ColumnWindow,
	RowHeightValue,
} from "@/lib/data-grid-types";
import {
	CELL_TINTS,
	getCellLayoutStyle,
	getColumnBorderVisibility,
	getFocusedCellPosition,
	getIsDataColumn,
	getIsInGridPopup,
	getRowCellSelectionKey,
	getRowHeightValue,
	getWindowedColumns,
} from "@/lib/data-grid-utils";

const EMPTY_CELL_SELECTION_BOUNDS: CellSelectionBounds[] = [];

interface DataGridRowContextValue {
	adjustLayout: boolean;
	headerRowCount: number;
	isRowSelectionEnabled: boolean;
	readOnlyColumnIds: Set<string>;
	rowMapRef: React.RefObject<Map<number, HTMLDivElement>>;
	stretchColumns: boolean;
}

export const DataGridRowContext =
	React.createContext<DataGridRowContextValue | null>(null);

interface DataGridRowProps<TData extends RowData>
	extends React.ComponentProps<"div"> {
	columnWindow: ColumnWindow | null;
	isScrolling: boolean;
	leafColumns: Column<DataGridFeatures, TData>[];
	row: Row<DataGridFeatures, TData>;
	virtualItem: VirtualItem;
}

export const DataGridRow = React.memo(
	DataGridRowImpl,
	(prev, next) =>
		prev.row.id === next.row.id &&
		prev.row.original === next.row.original &&
		prev.leafColumns === next.leafColumns &&
		prev.virtualItem.index === next.virtualItem.index &&
		prev.virtualItem.start === next.virtualItem.start &&
		prev.columnWindow === next.columnWindow &&
		prev.isScrolling === next.isScrolling
) as typeof DataGridRowImpl;

function DataGridRowImpl<TData extends RowData>({
	row,
	leafColumns: _leafColumns,
	virtualItem,
	...props
}: DataGridRowProps<TData>) {
	// Re-renders on `leafColumns` changes so the selector re-reads the row's cells.
	"use no memo";
	const table = row.table;
	const rowIndex = virtualItem.index;

	return (
		<Subscribe
			selector={(state) => selectRowState(table, state, row, rowIndex)}
			source={table.store}
		>
			{(rowState) => (
				<DataGridRowContent
					rowState={rowState}
					virtualItem={virtualItem}
					{...props}
				/>
			)}
		</Subscribe>
	);
}

interface RowState<TData extends RowData> {
	activeSearchColumnId: string | null;
	cellSelectionKey: string;
	columnSizing: TableState<DataGridFeatures>["columnSizing"];
	editingColumnId: string | null;
	focusedColumnId: string | null;
	isRowSelected: boolean;
	presenceColumns: Map<string, CellPresence> | null;
	rowHeight: RowHeightValue;
	searchMatchColumns: Set<string> | null;
	visibleCells: Cell<DataGridFeatures, TData>[];
}

function selectRowState<TData extends RowData>(
	table: Table<DataGridFeatures, TData>,
	state: TableState<DataGridFeatures>,
	row: Row<DataGridFeatures, TData>,
	rowIndex: number
): RowState<TData> {
	const rowId = row.id;
	const activeRange = state.cellSelection[state.cellSelection.length - 1];
	const editingCell = state.editingCell;
	const activeSearchMatch = table.getActiveSearchMatch();
	const cellSelectionBounds =
		table.options.enableSingleCellSelection || table.getHasCellRangeSelection()
			? table.getCellSelectionBounds()
			: EMPTY_CELL_SELECTION_BOUNDS;
	const isRowSelected = !!state.rowSelection[rowId];
	const currentRow = table.getRowModel().rows[rowIndex];

	return {
		activeSearchColumnId:
			activeSearchMatch?.rowId === rowId ? activeSearchMatch.columnId : null,
		cellSelectionKey:
			!isRowSelected && getHasKeys(state.rowSelection)
				? ""
				: getRowCellSelectionKey(cellSelectionBounds, rowIndex),
		columnSizing: state.columnSizing,
		editingColumnId: editingCell?.rowId === rowId ? editingCell.columnId : null,
		focusedColumnId:
			state.focusedHeaderColumnId === null && activeRange?.anchorRowId === rowId
				? activeRange.anchorColumnId
				: null,
		isRowSelected,
		presenceColumns: table.getCellPresenceByRowId().get(rowId) ?? null,
		rowHeight: state.rowHeight,
		searchMatchColumns: table.getSearchMatchesByRowId().get(rowId) ?? null,
		visibleCells: (currentRow?.id === rowId
			? currentRow
			: row
		).getVisibleCells(),
	};
}

function getHasKeys(object: object) {
	for (const _ in object) {
		return true;
	}
	return false;
}

interface DataGridRowContentProps<TData extends RowData>
	extends Omit<DataGridRowProps<TData>, "row" | "leafColumns"> {
	rowState: RowState<TData>;
}

function DataGridRowContent<TData extends RowData>({
	ref,
	virtualItem,
	columnWindow,
	rowState,
	isScrolling,
	className,
	style,
	...props
}: DataGridRowContentProps<TData>) {
	const {
		stretchColumns,
		adjustLayout,
		readOnlyColumnIds,
		rowMapRef,
		headerRowCount,
		isRowSelectionEnabled,
	} = useDataGridRowContext();
	const virtualRowIndex = virtualItem.index;
	const {
		visibleCells,
		rowHeight,
		focusedColumnId,
		editingColumnId,
		cellSelectionKey,
		searchMatchColumns,
		activeSearchColumnId,
		presenceColumns,
		isRowSelected,
	} = rowState;

	const onRowChange = React.useCallback(
		(node: HTMLDivElement | null) => {
			if (node) {
				rowMapRef.current.set(virtualRowIndex, node);
			} else {
				rowMapRef.current.delete(virtualRowIndex);
			}
		},
		[virtualRowIndex, rowMapRef]
	);

	const rowRef = useMergedRefs(ref, onRowChange);

	return (
		<div
			aria-rowindex={headerRowCount + virtualRowIndex + 1}
			aria-selected={isRowSelectionEnabled ? isRowSelected : undefined}
			data-index={virtualRowIndex}
			data-slot="data-grid-row"
			role="row"
			tabIndex={-1}
			{...props}
			className={cn("absolute flex w-full border-b", className)}
			ref={rowRef}
			style={{
				height: `${getRowHeightValue(rowHeight)}px`,
				...(adjustLayout
					? { top: `${virtualItem.start}px` }
					: { transform: `translateY(${virtualItem.start}px)` }),
				...style,
			}}
		>
			{getWindowedColumns(visibleCells, columnWindow).map((entry) => {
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

				const { item: cell, colIndex: columnIndex } = entry;
				const columnId = cell.column.id;

				const isCellFocused = focusedColumnId === columnId;
				const isCellEditing = editingColumnId === columnId;
				const isCellSelected = cellSelectionKey !== "" && cell.getIsSelected();
				const isUtilityCell = !getIsDataColumn(cell.column);

				const isSearchMatch = searchMatchColumns?.has(columnId) ?? false;
				const isActiveSearchMatch = activeSearchColumnId === columnId;

				const nextCell = visibleCells[columnIndex + 1];
				const { showEndBorder, showStartBorder } = getColumnBorderVisibility({
					column: cell.column,
					nextColumn: nextCell?.column,
				});

				const pinned = cell.column.getIsPinned();
				const pinnedOffset =
					pinned === "start"
						? cell.column.getStart("start")
						: pinned === "end"
							? cell.column.getAfter("end")
							: 0;

				if (isUtilityCell) {
					const isSelectColumn = columnId === "select";

					return (
						<DataGridUtilityCell
							cell={cell}
							columnIndex={columnIndex}
							grow={stretchColumns && !isSelectColumn}
							isFocused={isCellFocused}
							isRowSelected={isRowSelected}
							key={columnId}
							pinned={pinned}
							pinnedOffset={pinnedOffset}
							showEndBorder={showEndBorder && !isSelectColumn}
							showStartBorder={showStartBorder && !isSelectColumn}
							width={cell.column.getSize()}
						/>
					);
				}

				return (
					<DataGridDataCell
						cell={cell}
						columnIndex={columnIndex}
						grow={stretchColumns}
						isActiveSearchMatch={isActiveSearchMatch}
						isEditing={isCellEditing}
						isFocused={isCellFocused}
						isScrolling={isScrolling}
						isSearchMatch={isSearchMatch}
						isSelected={isCellSelected}
						key={columnId}
						pinned={pinned}
						pinnedOffset={pinnedOffset}
						presence={presenceColumns?.get(columnId) ?? null}
						readOnly={readOnlyColumnIds.has(columnId)}
						rowHeight={rowHeight}
						showEndBorder={showEndBorder}
						showStartBorder={showStartBorder}
						width={cell.column.getSize()}
					/>
				);
			})}
		</div>
	);
}

function useDataGridRowContext() {
	const context = React.use(DataGridRowContext);
	if (!context) {
		throw new Error("`DataGridRow` must be rendered within `DataGrid`");
	}
	return context;
}

interface DataGridUtilityCellProps<TData extends RowData> {
	cell: Cell<DataGridFeatures, TData>;
	columnIndex: number;
	grow: boolean;
	isFocused: boolean;
	isRowSelected: boolean;
	pinned: ColumnPinningPosition;
	pinnedOffset: number;
	showEndBorder: boolean;
	showStartBorder: boolean;
	width: number;
}

const DataGridUtilityCell = React.memo(
	DataGridUtilityCellImpl
) as typeof DataGridUtilityCellImpl;

function DataGridUtilityCellImpl<TData extends RowData>({
	cell,
	columnIndex,
	width,
	isFocused,
	isRowSelected,
	pinned,
	pinnedOffset,
	grow,
	showStartBorder,
	showEndBorder,
}: DataGridUtilityCellProps<TData>) {
	// Utility renderers read row state, like selection, through the stable `cell`.
	"use no memo";
	const onFocus = React.useCallback(
		(event: React.FocusEvent<HTMLDivElement>) => {
			if (getIsInGridPopup(event.target, event.currentTarget)) {
				return;
			}

			const { table, row, column } = cell;
			const ranges = table.atoms.cellSelection.get();
			const focusedCell = getFocusedCellPosition(ranges);
			if (focusedCell?.rowId === row.id && focusedCell.columnId === column.id) {
				return;
			}

			if (table.getHasRowSelection()) {
				table.setCellSelection([
					...ranges.slice(0, -1),
					{
						anchorColumnId: column.id,
						anchorRowId: row.id,
						focusColumnId: column.id,
						focusRowId: row.id,
					},
				]);
				return;
			}

			table.setFocusedCell(row.id, column.id);
		},
		[cell]
	);

	return (
		<div
			aria-colindex={columnIndex + 1}
			className={cn("h-full px-3 pt-1.75 pb-2 outline-none", {
				"bg-background": !isRowSelected,
				"border-e": showEndBorder,
				"border-s": showStartBorder,
				grow,
				[CELL_TINTS.tinted]: isRowSelected,
				[CELL_TINTS.selected]: isRowSelected,
				"ring-1 ring-ring ring-inset": isFocused,
			})}
			data-column-id={cell.column.id}
			data-focused={isFocused ? "" : undefined}
			data-row-id={cell.row.id}
			data-slot="data-grid-cell"
			data-utility=""
			onFocus={onFocus}
			role="gridcell"
			style={getCellLayoutStyle({ pinned, pinnedOffset, width })}
			tabIndex={-1}
		>
			{flexRender(cell.column.columnDef.cell, cell.getContext())}
		</div>
	);
}
