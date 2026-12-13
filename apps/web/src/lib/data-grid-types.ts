import type {
	Cell,
	ColumnPinningPosition,
	RowData,
} from "@tanstack/react-table";
import type * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

export type Direction = "ltr" | "rtl";

export type RowHeightValue = "short" | "medium" | "tall" | "extra-tall";

export type NavigationDirection =
	| "up"
	| "down"
	| "left"
	| "right"
	| "home"
	| "end"
	| "ctrl+up"
	| "ctrl+down"
	| "ctrl+home"
	| "ctrl+end"
	| "pageup"
	| "pagedown"
	| "pageleft"
	| "pageright"
	| "tab"
	| "shift+tab";

export interface ColumnSelectOption {
	count?: number;
	icon?: React.ComponentType<React.ComponentProps<"svg">>;
	label: string;
	value: string;
}

export type PlainColumnVariant = "text" | "long-text" | "url" | "date";

export interface ColumnVariantOptions {
	boolean: {
		control?: "checkbox" | "switch";
	};
	file: {
		maxFileSize?: number;
		maxFiles?: number;
		accept?: string;
		multiple?: boolean;
	};
	"multi-select": {
		options: ColumnSelectOption[];
	};
	number: {
		min?: number;
		max?: number;
		step?: number;
		format?: Intl.NumberFormatOptions;
	};
	select: {
		options: ColumnSelectOption[];
	};
}

export type ColumnVariant = PlainColumnVariant | keyof ColumnVariantOptions;

export type ColumnVariantMeta =
	| { variant?: PlainColumnVariant }
	| {
			[TVariant in keyof ColumnVariantOptions]: {
				variant: TVariant;
			} & ColumnVariantOptions[TVariant];
	  }[keyof ColumnVariantOptions];

export type DataGridColumnMeta = {
	label?: string;
	icon?: React.ComponentType<React.ComponentProps<"svg">>;
	editor?: React.ComponentType<CellEditorProps>;
	parseValue?: (text: string) => unknown;
	formatValue?: (value: unknown) => string;
	emptyValue?: unknown;
	writeCell?: (element: HTMLElement, value: unknown) => void;
} & ColumnVariantMeta;

export interface CellEditorProps {
	onCancel: () => void;
	onCommit: () => void;
	onValueChange: (value: unknown) => void;
	pendingChar: string | null;
	value: unknown;
}

export interface FileCellData {
	id: string;
	name: string;
	size: number;
	type: string;
	url?: string;
}

export interface CellPosition {
	columnId: string;
	rowId: string;
}

export interface CellPresence extends CellPosition {
	color: string;
	name: string;
}

export interface EditingCell extends CellPosition {
	pendingChar?: string;
}

export interface StartEditingOptions {
	pendingChar?: string;
}

export interface StopEditingOptions {
	direction?: NavigationDirection;
	moveToNextRow?: boolean;
}

export interface CellUpdate {
	columnId: string;
	rowId: string;
	value: unknown;
}

export interface RowUpdate {
	rowId: string;
	values: Record<string, unknown>;
}

export interface UpdateCellsOptions {
	batch?: boolean;
	history?: boolean;
}

export interface CellChange {
	columnId: string;
	newValue: unknown;
	previousValue: unknown;
	rowId: string;
}

export type DataChangeReason =
	| "edit"
	| "paste"
	| "update-cells"
	| "add-rows"
	| "delete-rows"
	| "undo"
	| "redo";

export interface DataChangeDetails<TData = unknown> {
	addedRows: TData[];
	changes: CellChange[];
	reason: DataChangeReason;
	removedRows: TData[];
}

export interface AddRowsOptions {
	afterRowId?: string;
	beforeRowId?: string;
}

export type CreateRowDetails =
	| {
			reason: "add-row-press";
			event?:
				| React.MouseEvent<HTMLDivElement>
				| React.KeyboardEvent<HTMLDivElement>;
	  }
	| { reason: "insert-below"; event: KeyboardEvent; afterRowId: string }
	| { reason: "paste"; event?: undefined };

export interface UndoRedoState {
	canRedo: boolean;
	canUndo: boolean;
}

export type ColumnValueReader<TData extends RowData = RowData> = (row: {
	original: TData;
	index: number;
}) => unknown;

export interface ColumnWindowItem {
	end: number;
	index: number;
	start: number;
}

export interface ColumnWindow {
	centerCount: number;
	centerEnd: number;
	centerStart: number;
	items: ColumnWindowItem[];
	startCount: number;
}

export interface DataGridCellProps<TData extends RowData> {
	cell: Cell<DataGridFeatures, TData>;
	columnIndex: number;
	grow: boolean;
	isActiveSearchMatch: boolean;
	isEditing: boolean;
	isFocused: boolean;
	isSearchMatch: boolean;
	isSelected: boolean;
	pinned: ColumnPinningPosition;
	pinnedOffset: number;
	presence: CellPresence | null;
	readOnly: boolean;
	rowHeight: RowHeightValue;
	showEndBorder: boolean;
	showStartBorder: boolean;
	width: number;
}

export interface PasteResult {
	addedRowCount: number;
	cellCount: number;
	skippedCount: number;
}

export interface ClipboardNotice {
	message: string;
	paste?: PasteResult;
	variant: "success" | "error";
}

export interface ContextMenuState {
	open: boolean;
	x: number;
	y: number;
}

export interface PasteDialogState {
	clipboardText: string;
	open: boolean;
	rowsNeeded: number;
}

export type TextFilterOperator =
	| "contains"
	| "notContains"
	| "equals"
	| "notEquals"
	| "startsWith"
	| "endsWith"
	| "isEmpty"
	| "isNotEmpty";

export type NumberFilterOperator =
	| "equals"
	| "notEquals"
	| "lessThan"
	| "lessThanOrEqual"
	| "greaterThan"
	| "greaterThanOrEqual"
	| "isBetween"
	| "isEmpty"
	| "isNotEmpty";

export type DateFilterOperator =
	| "equals"
	| "notEquals"
	| "before"
	| "after"
	| "onOrBefore"
	| "onOrAfter"
	| "isBetween"
	| "isEmpty"
	| "isNotEmpty";

export type SelectFilterOperator =
	| "is"
	| "isNot"
	| "isAnyOf"
	| "isNoneOf"
	| "isEmpty"
	| "isNotEmpty";

export type BooleanFilterOperator = "isTrue" | "isFalse";

export type FilterOperator =
	| TextFilterOperator
	| NumberFilterOperator
	| DateFilterOperator
	| SelectFilterOperator
	| BooleanFilterOperator;

export interface FilterValue {
	endValue?: string | number;
	operator: FilterOperator;
	value?: string | number | string[];
}
