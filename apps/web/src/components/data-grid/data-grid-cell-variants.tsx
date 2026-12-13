"use client";

import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { ownerDocument } from "@base-ui/utils/owner";
import { platform } from "@base-ui/utils/platform";
import { activeElement, contains, getTarget } from "@base-ui/utils/shadowDom";
import { useIsoLayoutEffect } from "@base-ui/utils/useIsoLayoutEffect";
import { useStableCallback } from "@base-ui/utils/useStableCallback";
import { useTimeout } from "@base-ui/utils/useTimeout";
import { Badge } from "@ground/ui/components/badge";
import { Button } from "@ground/ui/components/button";
import { Calendar } from "@ground/ui/components/calendar";
import { Checkbox } from "@ground/ui/components/checkbox";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@ground/ui/components/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { Skeleton } from "@ground/ui/components/skeleton";
import { Switch } from "@ground/ui/components/switch";
import { Textarea } from "@ground/ui/components/textarea";
import { cn } from "@ground/ui/lib/utils";
import type { RowData } from "@tanstack/react-table";
import { Upload, X } from "lucide-react";
import * as React from "react";
import type { ExternalToast } from "sonner";
import { toast } from "sonner";
import {
	DataGridCell,
	useCellValue,
} from "@/components/data-grid/data-grid-cell";
import { useBadgeOverflow } from "@/hooks/use-badge-overflow";
import { useDebouncedCallback } from "@/hooks/use-debounced-callback";
import type {
	ColumnSelectOption,
	DataGridCellProps,
	FileCellData,
	StopEditingOptions,
} from "@/lib/data-grid-types";
import {
	createFileObjectUrl,
	execInsertText,
	formatDateForDisplay,
	formatDateToString,
	formatFileSize,
	formatNumberForDisplay,
	getBooleanCellValue,
	getCellKey,
	getColumnLabel,
	getColumnVariantOptions,
	getDateCellValue,
	getFileIcon,
	getFilesCellValue,
	getLineCount,
	getNumberCellValue,
	getOptionCellValue,
	getOptionsCellValue,
	getTextCellValue,
	getUrlHref,
	insertTextAtSelection,
	moveCaretToEdge,
	moveCaretToEnd,
	parseLocalDate,
	replaceEditableText,
	serializeCellValue,
} from "@/lib/data-grid-utils";

const CELL_EDITOR_CLASS_NAME =
	"max-w-(--available-width) rounded-none p-0 ring-inset data-open:animate-none data-closed:animate-none";
const CELL_BADGE_CLASS_NAME = "mt-0.5 mb-px h-4.25 px-1.5 py-0";

export function ShortTextCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { onCommit, onCancel, textProps } = useEditableText(props);

	return (
		<DataGridCell<TData>
			{...props}
			commitOnEnter
			onCancel={onCancel}
			onCommit={onCommit}
		>
			<EditableText {...textProps} />
		</DataGridCell>
	);
}

export function LongTextCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, isEditing, readOnly } = props;
	const initialValue = getTextCellValue(useCellValue(cell));
	const { value, setDraftValue, clearDraft } = useCellDraft({
		enabled: isEditing,
		fallback: initialValue,
		key: initialValue,
	});
	const textareaRef = React.useRef<HTMLTextAreaElement>(null);
	const containerRef = React.useRef<HTMLDivElement>(null);

	const editStartValueRef = React.useRef(initialValue);
	const isCancelingRef = React.useRef(false);
	const wasEditingRef = React.useRef(false);

	React.useEffect(() => {
		if (isEditing && !wasEditingRef.current) {
			editStartValueRef.current = initialValue;
			isCancelingRef.current = false;
		}
		wasEditingRef.current = isEditing;
	}, [isEditing, initialValue]);

	const debouncedSave = useDebouncedCallback((newValue: string) => {
		if (!readOnly) {
			cell.setValue(newValue);
		}
	}, 300);

	const onSave = React.useCallback(
		(options?: StopEditingOptions) => {
			debouncedSave.cancel();
			if (isCancelingRef.current) {
				cell.table.stopEditing(options);
				return;
			}
			if (!readOnly && value !== initialValue) {
				cell.setValue(value);
			}
			clearDraft();
			cell.table.stopEditing(options);
		},
		[cell, value, initialValue, readOnly, debouncedSave, clearDraft]
	);

	const onCancel = React.useCallback(() => {
		debouncedSave.cancel();
		isCancelingRef.current = true;
		clearDraft();
		const editStartValue = editStartValueRef.current;
		if (!readOnly && getTextCellValue(cell.getValue()) !== editStartValue) {
			cell.setValue(editStartValue);
		}
		cell.table.stopEditing();
	}, [cell, readOnly, debouncedSave, clearDraft]);

	const onOpenChange = React.useCallback(
		(open: boolean, reason: PopoverPrimitive.Root.ChangeEventReason) => {
			if (open && !readOnly) {
				cell.startEditing();
			} else if (reason === "escape-key") {
				onCancel();
			} else {
				onSave();
			}
		},
		[cell, readOnly, onSave, onCancel]
	);

	const onOpenFocus = React.useCallback(() => {
		const textarea = textareaRef.current;
		if (!textarea) {
			return;
		}

		textarea.focus();
		const length = textarea.value.length;
		textarea.setSelectionRange(length, length);

		const pendingChar = getPendingChar(cell);
		if (pendingChar) {
			requestAnimationFrame(() => {
				const textarea = textareaRef.current;
				if (textarea && activeElement(ownerDocument(textarea)) === textarea) {
					insertTextAtSelection(textarea, pendingChar);
					textarea.scrollTop = textarea.scrollHeight;
				}
			});
		} else {
			textarea.scrollTop = textarea.scrollHeight;
		}
	}, [cell]);

	const onBlur = React.useCallback(() => onSave(), [onSave]);

	const onChange = React.useCallback(
		(event: React.ChangeEvent<HTMLTextAreaElement>) => {
			const newValue = event.target.value;
			setDraftValue(newValue);
			debouncedSave(newValue);
		},
		[debouncedSave, setDraftValue]
	);

	return (
		<DataGridCell<TData>
			{...props}
			onCancel={onCancel}
			onCommit={onSave}
			ref={containerRef}
		>
			<CellEditorPopover
				cell={cell}
				className="w-100"
				containerRef={containerRef}
				onOpenChange={onOpenChange}
				onOpenFocus={onOpenFocus}
				open={isEditing}
				overlap
				readOnly={readOnly}
				side="bottom"
			>
				<Textarea
					aria-label={getColumnLabel(cell.column)}
					className="max-h-75 min-h-37.5 resize-none overflow-y-auto rounded-none border-0 px-2 pt-1.75 shadow-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset dark:bg-transparent"
					onBlur={onBlur}
					onChange={onChange}
					placeholder="Enter text..."
					ref={textareaRef}
					value={value}
				/>
			</CellEditorPopover>
			<span data-slot="data-grid-cell-content" dir="auto">
				{value}
			</span>
		</DataGridCell>
	);
}

export function NumberCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, isEditing, readOnly } = props;
	const initialValue = getNumberCellValue(useCellValue(cell));
	const { value, setDraftValue, clearDraft } = useCellDraft({
		enabled: isEditing,
		fallback: String(initialValue ?? ""),
		key: initialValue,
	});
	const inputRef = React.useRef<HTMLInputElement>(null);
	const isCancelingRef = React.useRef(false);
	const prevIsEditingRef = React.useRef(false);

	const numberMeta = getColumnVariantOptions(cell.column, "number");
	const min = numberMeta?.min;
	const max = numberMeta?.max;
	const step = numberMeta?.step;
	const format = numberMeta?.format;
	const displayNumber = getNumberCellValue(value);
	const inputMode =
		min !== undefined && min >= 0
			? Number.isInteger(min) && (step === undefined || Number.isInteger(step))
				? "numeric"
				: "decimal"
			: undefined;

	const onSave = React.useCallback(
		(options?: StopEditingOptions) => {
			const numValue = value === "" ? null : Number(value);
			if (!readOnly && numValue !== initialValue) {
				cell.setValue(numValue);
			}
			clearDraft();
			cell.table.stopEditing(options);
		},
		[cell, initialValue, value, readOnly, clearDraft]
	);

	const onBlur = React.useCallback(() => {
		// Escape blurs too, and the typed value hasn't been cleared by then.
		if (isCancelingRef.current) {
			isCancelingRef.current = false;
			cell.table.stopEditing();
			return;
		}
		onSave();
	}, [cell, onSave]);

	const onChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			setDraftValue(event.target.value);
		},
		[setDraftValue]
	);

	const onCancel = React.useCallback(() => {
		clearDraft();
		isCancelingRef.current = true;
		inputRef.current?.blur();
	}, [clearDraft]);

	const onInputKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLInputElement>) => {
			const edge = getInlineNavigationEdge(event);
			if (!edge) {
				return;
			}

			const isPageKey = event.key === "PageUp" || event.key === "PageDown";
			// Gecko keeps input selection private, so only block keys that scroll.
			if (platform.engine.gecko) {
				if (isPageKey || (platform.os.mac && !event.shiftKey)) {
					event.preventDefault();
					event.stopPropagation();
				}
				return;
			}

			event.preventDefault();
			event.stopPropagation();

			const input = event.currentTarget;
			const selection = ownerDocument(input).getSelection();
			if (selection && typeof selection.modify === "function") {
				selection.modify(
					event.shiftKey ? "extend" : "move",
					edge === "start" ? "backward" : "forward",
					"lineboundary"
				);
			}
			input.scrollLeft =
				edge === "start"
					? 0
					: getComputedStyle(input).direction === "rtl"
						? -input.scrollWidth
						: input.scrollWidth;
		},
		[]
	);

	React.useEffect(() => {
		const wasEditing = prevIsEditingRef.current;
		prevIsEditingRef.current = isEditing;

		if (isEditing && !wasEditing && inputRef.current) {
			isCancelingRef.current = false;
			inputRef.current.focus();

			const pendingChar = getPendingChar(cell);
			if (pendingChar) {
				inputRef.current.select();
				if (!execInsertText(pendingChar)) {
					setDraftValue(pendingChar);
				}
			}
		}
	}, [cell, isEditing, setDraftValue]);

	return (
		<DataGridCell<TData>
			{...props}
			commitOnEnter
			onCancel={onCancel}
			onCommit={onSave}
		>
			{isEditing ? (
				<input
					aria-label={getColumnLabel(cell.column)}
					className="w-full border-none bg-transparent p-0 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
					defaultValue={value}
					inputMode={inputMode}
					max={max}
					min={min}
					onBlur={onBlur}
					onChange={onChange}
					onKeyDown={onInputKeyDown}
					ref={inputRef}
					step={step}
					type="number"
				/>
			) : (
				<span
					className="tabular-nums"
					data-slot="data-grid-cell-content"
					dir="auto"
				>
					{displayNumber === null
						? ""
						: formatNumberForDisplay(displayNumber, format)}
				</span>
			)}
		</DataGridCell>
	);
}

export function UrlCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { isEditing, isFocused } = props;
	const { value, onCommit, onCancel, textProps } = useEditableText({
		...props,
		parse: parseUrlText,
	});

	const onWrapperKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (
				!isEditing &&
				isFocused &&
				event.key === "Enter" &&
				(event.ctrlKey || event.metaKey)
			) {
				event.preventDefault();
				if (!value) {
					return;
				}
				const href = getUrlHref(value);
				if (href) {
					window.open(href, "_blank", "noopener,noreferrer");
				} else {
					toastDangerousUrl();
				}
			}
		},
		[isEditing, isFocused, value]
	);

	const onLinkClick = React.useCallback(
		(event: React.MouseEvent<HTMLAnchorElement>) => {
			if (isEditing) {
				event.preventDefault();
				return;
			}

			const href = getUrlHref(value);
			if (!href) {
				event.preventDefault();
				toastDangerousUrl();
				return;
			}

			event.stopPropagation();
		},
		[isEditing, value]
	);

	const displayValue = isEditing ? "" : value;
	const urlHref = displayValue ? getUrlHref(displayValue) : "";
	const isDangerousUrl = displayValue && !urlHref;

	return (
		<DataGridCell<TData>
			{...props}
			commitOnEnter
			onCancel={onCancel}
			onCommit={onCommit}
			onKeyDown={onWrapperKeyDown}
		>
			{!isEditing && displayValue ? (
				<div
					className="size-full overflow-hidden"
					data-slot="data-grid-cell-content"
					dir="auto"
				>
					<a
						className="truncate text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary/60 data-invalid:cursor-not-allowed data-focused:text-foreground data-invalid:text-destructive data-focused:decoration-foreground/50 data-invalid:decoration-destructive/50 data-focused:hover:decoration-foreground/70 data-invalid:hover:decoration-destructive/70"
						data-focused={isFocused && !isDangerousUrl ? "" : undefined}
						data-invalid={isDangerousUrl ? "" : undefined}
						href={urlHref}
						onClick={onLinkClick}
						rel="noopener noreferrer"
						tabIndex={-1}
						target="_blank"
					>
						{displayValue}
					</a>
				</div>
			) : (
				<EditableText {...textProps} />
			)}
		</DataGridCell>
	);
}

export function BooleanCell<TData extends RowData>(
	props: Omit<DataGridCellProps<TData>, "isEditing">
) {
	const { cell, isFocused, readOnly } = props;
	const value = getBooleanCellValue(useCellValue(cell));
	const control =
		getColumnVariantOptions(cell.column, "boolean")?.control ?? "checkbox";
	const containerRef = React.useRef<HTMLDivElement>(null);
	const mouseDownStateRef = React.useRef<
		"focused" | "unfocused" | "dragged" | null
	>(null);

	const onCheckedChange = React.useCallback(
		(checked: boolean) => {
			if (readOnly) {
				return;
			}
			cell.setValue(checked);
		},
		[cell, readOnly]
	);

	const onWrapperKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (
				isFocused &&
				!readOnly &&
				(event.key === " " || event.key === "Enter")
			) {
				event.preventDefault();
				event.stopPropagation();
				onCheckedChange(!value);
			}
		},
		[isFocused, value, onCheckedChange, readOnly]
	);

	const onWrapperMouseDown = React.useCallback(
		(event: React.MouseEvent) => {
			if (event.button !== 0) {
				return;
			}
			mouseDownStateRef.current =
				!(event.ctrlKey || event.metaKey || event.shiftKey) &&
				isFocused &&
				!cell.table.getHasCellRangeSelection() &&
				!cell.table.getHasRowSelection()
					? "focused"
					: "unfocused";
		},
		[cell, isFocused]
	);

	const onWrapperMouseLeave = React.useCallback(() => {
		if (
			mouseDownStateRef.current === "focused" &&
			cell.table.getCellDragAnchor()
		) {
			mouseDownStateRef.current = "dragged";
		}
	}, [cell]);

	const onWrapperClick = React.useCallback(
		(event: React.MouseEvent) => {
			const mouseDownState = mouseDownStateRef.current;
			mouseDownStateRef.current = null;
			if (readOnly || mouseDownState === "unfocused") {
				return;
			}
			if (mouseDownState === null && !isFocused) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			if (mouseDownState !== "dragged") {
				onCheckedChange(!value);
			}
		},
		[isFocused, value, onCheckedChange, readOnly]
	);

	const onControlClick = React.useCallback((event: React.MouseEvent) => {
		event.stopPropagation();
	}, []);

	const onControlMouseDown = React.useCallback(
		(event: React.MouseEvent<HTMLElement>) => {
			event.stopPropagation();
			event.preventDefault();
			mouseDownStateRef.current = null;
			cell.table.clearRowSelection();
			cell.table.setFocusedCell(cell.row.id, cell.column.id);
			cell.table.setEditingCell(null);
			containerRef.current?.focus();
		},
		[cell]
	);

	const onControlDoubleClick = React.useCallback(
		(event: React.MouseEvent<HTMLElement>) => {
			event.stopPropagation();
		},
		[]
	);

	return (
		<DataGridCell<TData>
			{...props}
			className="flex size-full justify-center"
			isEditing={false}
			onClick={onWrapperClick}
			onKeyDown={onWrapperKeyDown}
			onMouseDown={onWrapperMouseDown}
			onMouseLeave={onWrapperMouseLeave}
			ref={containerRef}
		>
			{control === "switch" ? (
				<Switch
					aria-label={getColumnLabel(cell.column)}
					checked={value}
					disabled={readOnly}
					onCheckedChange={onCheckedChange}
					onClick={onControlClick}
					onDoubleClick={onControlDoubleClick}
					onMouseDown={onControlMouseDown}
					size="sm"
					tabIndex={-1}
				/>
			) : (
				<Checkbox
					aria-label={getColumnLabel(cell.column)}
					checked={value}
					className="border-primary"
					disabled={readOnly}
					onCheckedChange={onCheckedChange}
					onClick={onControlClick}
					onDoubleClick={onControlDoubleClick}
					onMouseDown={onControlMouseDown}
					tabIndex={-1}
				/>
			)}
		</DataGridCell>
	);
}

const NO_OPTIONS: ColumnSelectOption[] = [];

export function SelectCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, isEditing, readOnly } = props;
	const value = getOptionCellValue(useCellValue(cell));
	const containerRef = React.useRef<HTMLDivElement>(null);
	const commandRef = React.useRef<HTMLDivElement>(null);
	const options =
		getColumnVariantOptions(cell.column, "select")?.options ?? NO_OPTIONS;

	const onValueChange = React.useCallback(
		(newValue: string) => {
			if (readOnly) {
				return;
			}
			cell.setValue(newValue);
			cell.table.stopEditing();
		},
		[cell, readOnly]
	);

	const onOpenFocus = React.useCallback(() => {
		commandRef.current?.focus();
	}, []);

	const displayLabel = value ? getOptionLabel(options, value) : null;

	return (
		<DataGridCell<TData>
			{...props}
			onMouseDown={isEditing ? onEditingCellMouseDown : undefined}
			ref={containerRef}
		>
			<CellEditorPopover
				cell={cell}
				className="w-(--anchor-width) min-w-36"
				containerRef={containerRef}
				onOpenFocus={onOpenFocus}
				open={isEditing}
				readOnly={readOnly}
			>
				<Command
					className="bg-transparent p-px outline-none"
					defaultValue={value ?? undefined}
					loop
					ref={commandRef}
					tabIndex={-1}
				>
					<CommandList>
						<CommandGroup className="p-1.5">
							{options.map((option) => (
								<CommandItem
									data-checked={option.value === value}
									key={option.value}
									keywords={[option.label]}
									onSelect={onValueChange}
									value={option.value}
								>
									<span>{option.label}</span>
								</CommandItem>
							))}
						</CommandGroup>
					</CommandList>
				</Command>
			</CellEditorPopover>
			{displayLabel ? (
				<Badge
					className="mt-0.5 mb-px h-auto whitespace-pre-wrap px-1.5 py-0 leading-3.75"
					data-slot="data-grid-cell-content"
					dir="auto"
					variant="secondary"
				>
					{displayLabel}
				</Badge>
			) : null}
		</DataGridCell>
	);
}

export function MultiSelectCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, width, rowHeight, isEditing, readOnly } = props;
	const rowId = cell.row.id;
	const columnId = cell.column.id;
	const rawValue = useCellValue(cell);
	const cellValue = React.useMemo(
		() => getOptionsCellValue(rawValue),
		[rawValue]
	);

	const cellKey = getCellKey(rowId, columnId);

	const {
		value: selectedValues,
		setDraftValue: setDraftValues,
		clearDraft,
	} = useCellDraft({ fallback: cellValue, key: cellValue });
	const {
		value: searchValue,
		setDraftValue: onSearchValueChange,
		clearDraft: clearSearch,
	} = useCellDraft({ fallback: "", key: cellKey });
	const containerRef = React.useRef<HTMLDivElement>(null);
	const inputRef = React.useRef<HTMLInputElement>(null);
	const options =
		getColumnVariantOptions(cell.column, "multi-select")?.options ?? NO_OPTIONS;

	const commitValues = React.useCallback(
		(newValues: string[]) => {
			setDraftValues(newValues);
			queueMicrotask(() => {
				cell.setValue(newValues);
				clearDraft();
				inputRef.current?.focus();
			});
		},
		[cell, setDraftValues, clearDraft]
	);

	const onValueChange = React.useCallback(
		(value: string) => {
			if (readOnly) {
				return;
			}
			commitValues(
				selectedValues.includes(value)
					? selectedValues.filter((v) => v !== value)
					: [...selectedValues, value]
			);
			clearSearch();
		},
		[readOnly, commitValues, selectedValues, clearSearch]
	);

	const removeValue = React.useCallback(
		(valueToRemove: string, event?: React.MouseEvent) => {
			if (readOnly) {
				return;
			}
			event?.stopPropagation();
			event?.preventDefault();
			commitValues(selectedValues.filter((v) => v !== valueToRemove));
		},
		[readOnly, commitValues, selectedValues]
	);

	const clearAll = React.useCallback(() => {
		if (readOnly) {
			return;
		}
		clearDraft();
		cell.setValue([]);
		queueMicrotask(() => inputRef.current?.focus());
	}, [cell, readOnly, clearDraft]);

	const onOpenChange = React.useCallback(
		(open: boolean) => {
			if (!open) {
				clearSearch();
			}
			setCellEditing(cell, open, readOnly);
		},
		[cell, readOnly, clearSearch]
	);

	const onOpenFocus = React.useCallback(() => {
		inputRef.current?.focus();
	}, []);

	const onCommit = React.useCallback(
		(options?: StopEditingOptions) => {
			clearSearch();
			cell.table.stopEditing(options);
		},
		[cell, clearSearch]
	);

	const onCancel = React.useCallback(() => {
		clearDraft();
		clearSearch();
		cell.table.stopEditing();
	}, [cell, clearDraft, clearSearch]);

	const onInputKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLInputElement>) => {
			if (event.key === "Backspace" && searchValue === "") {
				event.preventDefault();
				if (selectedValues.length > 0) {
					commitValues(selectedValues.slice(0, -1));
				} else {
					queueMicrotask(() => inputRef.current?.focus());
				}
			}
		},
		[searchValue, selectedValues, commitValues]
	);

	const displayLabels = selectedValues
		.map((value) => getOptionLabel(options, value))
		.filter(Boolean);

	const selectedValuesSet = React.useMemo(
		() => new Set(selectedValues),
		[selectedValues]
	);

	const lineCount = getLineCount(rowHeight);

	const { visibleItems: visibleLabels, hiddenCount: hiddenBadgeCount } =
		useBadgeOverflow({
			containerWidth: width,
			getLabel: (label) => label,
			items: displayLabels,
			lineCount,
		});

	return (
		<DataGridCell<TData>
			{...props}
			onCancel={onCancel}
			onCommit={onCommit}
			ref={containerRef}
		>
			{isEditing ? (
				<CellEditorPopover
					cell={cell}
					className="w-75 min-w-(--anchor-width)"
					containerRef={containerRef}
					onOpenChange={onOpenChange}
					onOpenFocus={onOpenFocus}
					open={isEditing}
					overlap
					readOnly={readOnly}
				>
					<Command className="bg-transparent p-px **:data-[slot=input-group-addon]:hidden **:data-[slot=input-group]:h-auto! **:data-[slot=command-input-wrapper]:min-w-16 **:data-[slot=command-input-wrapper]:flex-1 **:data-[slot=input-group]:rounded-none! **:data-[slot=input-group]:border-none **:data-[slot=input-group]:bg-transparent **:data-[slot=command-input-wrapper]:p-0 **:data-[slot=input-group]:dark:bg-transparent">
						<div className="flex flex-wrap items-center gap-1 border-b px-3.5 py-2 has-data-[slot=badge]:px-1.75">
							{selectedValues.map((value) => {
								const label = getOptionLabel(options, value);

								return (
									<Badge
										className="gap-1 px-1.5 py-px"
										key={value}
										variant="secondary"
									>
										{label}
										<button
											aria-label={`Remove ${label}`}
											onClick={(event) => removeValue(value, event)}
											onPointerDown={(event) => {
												event.preventDefault();
												event.stopPropagation();
											}}
											type="button"
										>
											<X className="size-3" />
										</button>
									</Badge>
								);
							})}
							<CommandInput
								aria-label={`Search ${getColumnLabel(cell.column)}`}
								className="p-0! pointer-coarse:text-base placeholder:text-muted-foreground"
								onKeyDown={onInputKeyDown}
								onValueChange={onSearchValueChange}
								placeholder={
									selectedValues.length > 0 ? undefined : "Search..."
								}
								ref={inputRef}
								value={searchValue}
							/>
						</div>
						<CommandList className="max-h-full">
							<CommandEmpty>No options found.</CommandEmpty>
							<CommandGroup className="max-h-75 scroll-py-1.5 overflow-y-auto overflow-x-hidden p-1.5">
								{options.map((option) => {
									const isSelected = selectedValuesSet.has(option.value);

									return (
										<CommandItem
											data-checked={isSelected}
											key={option.value}
											onSelect={() => onValueChange(option.value)}
											value={option.label}
										>
											<span>{option.label}</span>
										</CommandItem>
									);
								})}
							</CommandGroup>
							{selectedValues.length > 0 && (
								<>
									<CommandGroup className="p-1.5">
										<CommandItem
											className="justify-center text-muted-foreground"
											onSelect={clearAll}
										>
											Clear all
										</CommandItem>
									</CommandGroup>
								</>
							)}
						</CommandList>
					</Command>
				</CellEditorPopover>
			) : null}
			{displayLabels.length > 0 ? (
				<div className="flex flex-wrap items-center gap-x-1 overflow-hidden">
					{visibleLabels.map((label, index) => (
						<Badge
							className={cn(
								CELL_BADGE_CLASS_NAME,
								"max-w-full",
								hiddenBadgeCount > 0 &&
									index === visibleLabels.length - 1 &&
									"max-w-[calc(100%-2.75rem)]"
							)}
							key={selectedValues[index]}
							variant="secondary"
						>
							<span className="truncate" dir="auto">
								{label}
							</span>
						</Badge>
					))}
					{hiddenBadgeCount > 0 && <OverflowBadge count={hiddenBadgeCount} />}
				</div>
			) : null}
		</DataGridCell>
	);
}

export function DateCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, isEditing, readOnly } = props;
	const value = getDateCellValue(useCellValue(cell));
	const containerRef = React.useRef<HTMLDivElement>(null);
	const isInvalidDate = value !== "" && !parseLocalDate(value);

	const selectedDate = value ? (parseLocalDate(value) ?? undefined) : undefined;

	const onDateSelect = React.useCallback(
		(date: Date | undefined) => {
			if (!date || readOnly) {
				return;
			}

			cell.setValue(formatDateToString(date));
			cell.table.stopEditing();
		},
		[cell, readOnly]
	);

	return (
		<DataGridCell<TData>
			{...props}
			onMouseDown={isEditing ? onEditingCellMouseDown : undefined}
			ref={containerRef}
		>
			<CellEditorPopover
				cell={cell}
				className="w-auto"
				containerRef={containerRef}
				open={isEditing}
				readOnly={readOnly}
			>
				<Calendar
					autoFocus
					captionLayout="dropdown"
					defaultMonth={selectedDate}
					mode="single"
					onSelect={onDateSelect}
					selected={selectedDate}
				/>
			</CellEditorPopover>
			<span
				className="data-invalid:text-destructive"
				data-invalid={isInvalidDate ? "" : undefined}
				data-slot="data-grid-cell-content"
				dir="auto"
			>
				{formatDateForDisplay(value)}
			</span>
		</DataGridCell>
	);
}

export function FileCell<TData extends RowData>(
	props: DataGridCellProps<TData>
) {
	const { cell, width, rowHeight, isEditing, readOnly } = props;

	const labelId = React.useId();
	const descriptionId = React.useId();

	const rowId = cell.row.id;
	const columnId = cell.column.id;
	const cellKey = getCellKey(rowId, columnId);
	const rawValue = useCellValue(cell);
	const cellValue = React.useMemo(
		() => getFilesCellValue(rawValue),
		[rawValue]
	);

	const fileMeta = getColumnVariantOptions(cell.column, "file");
	const maxFileSize = fileMeta?.maxFileSize ?? 10 * 1024 * 1024;
	const maxFiles = fileMeta?.maxFiles ?? 10;
	const accept = fileMeta?.accept;
	const multiple = fileMeta?.multiple ?? false;

	const {
		value: uploadingFiles,
		setDraftValue: setUploadingFiles,
		clearDraft: clearUploadingFiles,
	} = useCellDraft<FileCellData[] | null>({ fallback: null, key: cellKey });
	const [deletingIds, setDeletingIds] = React.useState<Set<string>>(new Set());
	const {
		value: error,
		setDraftValue: setError,
		clearDraft: clearError,
	} = useCellDraft<string | null>({ fallback: null, key: cellValue });
	const errorTimeout = useTimeout();

	const files = React.useMemo(
		() => (uploadingFiles ? [...cellValue, ...uploadingFiles] : cellValue),
		[cellValue, uploadingFiles]
	);
	const uploadingIds = React.useMemo(
		() => new Set(uploadingFiles?.map((file) => file.id)),
		[uploadingFiles]
	);
	const isPending = uploadingFiles !== null || deletingIds.size > 0;

	const acceptedTypes = React.useMemo(
		() => (accept ? accept.split(",").map((t) => t.trim()) : null),
		[accept]
	);

	const flashError = React.useCallback(
		(message: string, toastOptions?: ExternalToast) => {
			setError(message);
			toast(message, toastOptions);
			errorTimeout.start(2000, clearError);
		},
		[setError, clearError, errorTimeout]
	);

	const addFiles = React.useCallback(
		async (newFiles: File[]) => {
			if (readOnly || isPending || newFiles.length === 0) {
				return;
			}
			clearError();

			if (maxFiles && cellValue.length + newFiles.length > maxFiles) {
				flashError(`Maximum ${maxFiles} files allowed`);
				return;
			}

			const accepted: { file: File; data: FileCellData }[] = [];
			const rejected: { name: string; reason: string }[] = [];

			for (const file of newFiles) {
				const reason = validateFile(file, maxFileSize, acceptedTypes);
				if (reason) {
					rejected.push({ name: file.name, reason });
					continue;
				}
				accepted.push({
					data: {
						id: crypto.randomUUID(),
						name: file.name,
						size: file.size,
						type: file.type,
						url: undefined,
					},
					file,
				});
			}

			const firstRejected = rejected[0];
			if (firstRejected) {
				const truncatedName =
					firstRejected.name.length > 20
						? `${firstRejected.name.slice(0, 20)}...`
						: firstRejected.name;

				flashError(firstRejected.reason, {
					description:
						rejected.length === 1
							? `"${truncatedName}" has been rejected`
							: `"${truncatedName}" and ${rejected.length - 1} more rejected`,
				});
			}

			if (accepted.length === 0) {
				return;
			}

			setUploadingFiles(accepted.map(({ data }) => data));

			let uploadedFiles: FileCellData[];

			if (cell.table.options.uploadFiles) {
				try {
					uploadedFiles = await cell.table.options.uploadFiles({
						columnId,
						files: accepted.map(({ file }) => file),
						rowId,
					});
				} catch (error) {
					toast.error(
						error instanceof Error
							? error.message
							: `Failed to upload ${accepted.length} file${accepted.length === 1 ? "" : "s"}`
					);
					clearUploadingFiles();
					return;
				}
			} else {
				uploadedFiles = accepted.map(({ file, data }) => ({
					...data,
					url: createFileObjectUrl(cell.table, file),
				}));
			}

			cell.setValue([
				...getFilesCellValue(cell.getValue()),
				...uploadedFiles.filter((file) => file.url !== undefined),
			]);
			clearUploadingFiles();
		},
		[
			cell,
			cellValue,
			maxFiles,
			maxFileSize,
			acceptedTypes,
			flashError,
			rowId,
			columnId,
			readOnly,
			isPending,
			clearError,
			setUploadingFiles,
			clearUploadingFiles,
		]
	);

	const deleteFiles = React.useCallback(
		async (fileIds: string[]) => {
			if (readOnly || isPending) {
				return;
			}
			clearError();

			const filesToDelete = cellValue.filter((file) =>
				fileIds.includes(file.id)
			);
			if (filesToDelete.length === 0) {
				return;
			}

			const idsToDelete = new Set(filesToDelete.map((file) => file.id));
			setDeletingIds(idsToDelete);

			if (cell.table.options.deleteFiles) {
				try {
					await cell.table.options.deleteFiles({
						columnId,
						fileIds: [...idsToDelete],
						rowId,
					});
				} catch (error) {
					toast.error(
						error instanceof Error
							? error.message
							: filesToDelete.length === 1
								? `Failed to delete ${filesToDelete[0]?.name}`
								: "Failed to delete files"
					);
					setDeletingIds(new Set());
					return;
				}
			}

			cell.setValue(
				getFilesCellValue(cell.getValue()).filter(
					(file) => !idsToDelete.has(file.id)
				)
			);
			setDeletingIds(new Set());
		},
		[cell, cellValue, rowId, columnId, readOnly, isPending, clearError]
	);

	const containerRef = React.useRef<HTMLDivElement>(null);
	const fileInputRef = React.useRef<HTMLInputElement>(null);
	const dropzoneRef = React.useRef<HTMLDivElement>(null);

	const onDropFiles = React.useCallback(
		(droppedFiles: File[]) => void addFiles(droppedFiles),
		[addFiles]
	);

	const { isDragActive: isDraggingOver, dropTargetProps: cellDropProps } =
		useFileDropTarget(onDropFiles);
	const { isDragActive: isDragging, dropTargetProps: dropzoneDropProps } =
		useFileDropTarget(onDropFiles);

	const onDropzoneClick = React.useCallback(() => {
		fileInputRef.current?.click();
	}, []);

	const onDropzoneKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				onDropzoneClick();
			}
		},
		[onDropzoneClick]
	);

	const onFileInputChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			const selectedFiles = Array.from(event.target.files ?? []);
			void addFiles(selectedFiles);
			event.target.value = "";
		},
		[addFiles]
	);

	const onOpenChange = React.useCallback(
		(open: boolean) => {
			clearError();
			setCellEditing(cell, open, readOnly);
		},
		[cell, readOnly, clearError]
	);

	const onEditorKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (event.key === "Escape") {
				event.stopPropagation();
			}
		},
		[]
	);

	const onOpenFocus = React.useCallback(() => {
		queueMicrotask(() => {
			dropzoneRef.current?.focus();
		});
	}, []);

	const onCancel = React.useCallback(() => {
		clearError();
		cell.table.stopEditing();
	}, [cell, clearError]);

	const onWrapperKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (isEditing && event.key === " ") {
				event.preventDefault();
				onDropzoneClick();
			}
		},
		[isEditing, onDropzoneClick]
	);

	const lineCount = getLineCount(rowHeight);

	const { visibleItems: visibleFiles, hiddenCount: hiddenFileCount } =
		useBadgeOverflow({
			cacheKeyPrefix: "file",
			containerWidth: width,
			getLabel: (file) => file.name,
			iconSize: 12,
			items: files,
			lineCount,
			maxWidth: 100,
		});

	return (
		<DataGridCell<TData>
			{...props}
			ref={containerRef}
			{...cellDropProps}
			className={cn({
				"ring-1 ring-primary/80 ring-inset": isDraggingOver,
			})}
			onCancel={onCancel}
			onKeyDown={onWrapperKeyDown}
		>
			{isEditing ? (
				<CellEditorPopover
					cell={cell}
					className="w-100"
					containerRef={containerRef}
					onKeyDown={onEditorKeyDown}
					onOpenChange={onOpenChange}
					onOpenFocus={onOpenFocus}
					open={isEditing}
					overlap
					readOnly={readOnly}
				>
					<div className="flex flex-col gap-2 p-3">
						<span className="sr-only" id={labelId}>
							File upload
						</span>
						<div
							aria-describedby={descriptionId}
							aria-disabled={isPending}
							aria-invalid={!!error}
							aria-labelledby={labelId}
							className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-6 outline-none transition-colors hover:bg-accent/30 focus-visible:border-ring/50 data-disabled:pointer-events-none data-dragging:border-primary/30 data-invalid:border-destructive data-dragging:bg-accent/30 data-disabled:opacity-50 data-invalid:ring-destructive/20"
							data-disabled={isPending ? "" : undefined}
							data-dragging={isDragging ? "" : undefined}
							data-invalid={error ? "" : undefined}
							onClick={onDropzoneClick}
							ref={dropzoneRef}
							role="region"
							tabIndex={isDragging || isPending ? -1 : 0}
							{...dropzoneDropProps}
							onKeyDown={onDropzoneKeyDown}
						>
							<Upload className="size-8 text-muted-foreground" />
							<div className="text-center text-sm">
								<p className="font-medium">
									{isDragging ? "Drop files here" : "Drag files here"}
								</p>
								<p className="text-muted-foreground text-xs">
									or click to browse
								</p>
							</div>
							<p className="text-muted-foreground text-xs" id={descriptionId}>
								{maxFileSize
									? `Max size: ${formatFileSize(maxFileSize)}${maxFiles ? ` • Max ${maxFiles} files` : ""}`
									: maxFiles
										? `Max ${maxFiles} files`
										: "Select files to upload"}
							</p>
						</div>
						<input
							accept={accept}
							aria-describedby={descriptionId}
							aria-labelledby={labelId}
							className="sr-only"
							multiple={multiple}
							onChange={onFileInputChange}
							ref={fileInputRef}
							type="file"
						/>
						{files.length > 0 && (
							<div className="flex flex-col gap-2">
								<div className="flex items-center justify-between">
									<p className="font-medium text-muted-foreground text-xs">
										{files.length} {files.length === 1 ? "file" : "files"}
									</p>
									<Button
										className="h-6 text-muted-foreground text-xs"
										disabled={isPending}
										onClick={() =>
											void deleteFiles(cellValue.map((file) => file.id))
										}
										type="button"
										variant="ghost"
									>
										Clear all
									</Button>
								</div>
								<div className="max-h-50 space-y-1 overflow-y-auto">
									{files.map((file) => {
										const FileIcon = getFileIcon(file.type);
										const isFileUploading = uploadingIds.has(file.id);
										const isFileDeleting = deletingIds.has(file.id);
										const isFilePending = isFileUploading || isFileDeleting;

										return (
											<div
												className="flex items-center gap-2 rounded-md border bg-muted/50 px-2 py-1.5 data-pending:opacity-60"
												data-pending={isFilePending ? "" : undefined}
												key={file.id}
											>
												{FileIcon && (
													<FileIcon className="size-4 shrink-0 text-muted-foreground" />
												)}
												<div className="flex-1 overflow-hidden">
													<p className="truncate text-sm">{file.name}</p>
													<p className="text-muted-foreground text-xs">
														{isFileUploading
															? "Uploading..."
															: isFileDeleting
																? "Deleting..."
																: formatFileSize(file.size)}
													</p>
												</div>
												<Button
													aria-label={`Remove ${file.name}`}
													className="size-5 rounded-sm"
													disabled={isPending}
													onClick={() => void deleteFiles([file.id])}
													size="icon"
													type="button"
													variant="ghost"
												>
													<X className="size-3" />
												</Button>
											</div>
										);
									})}
								</div>
							</div>
						)}
					</div>
				</CellEditorPopover>
			) : null}
			{isDraggingOver ? (
				<div className="flex items-center justify-center gap-2 text-primary text-sm">
					<Upload className="size-4" />
					<span>Drop files here</span>
				</div>
			) : files.length > 0 ? (
				<div className="flex flex-wrap items-center gap-x-1 overflow-hidden">
					{visibleFiles.map((file) => {
						const isUploading = uploadingIds.has(file.id);

						if (isUploading) {
							return (
								<Skeleton
									className="mt-0.5 mb-px h-4.25 shrink-0 px-1.5"
									key={file.id}
									style={{
										width: `${Math.min(file.name.length * 8 + 30, 100)}px`,
									}}
								/>
							);
						}

						const FileIcon = getFileIcon(file.type);

						return (
							<Badge
								className={cn(CELL_BADGE_CLASS_NAME, "gap-1")}
								key={file.id}
								variant="secondary"
							>
								{FileIcon && <FileIcon className="size-3 shrink-0" />}
								<span className="max-w-25 truncate" dir="auto">
									{file.name}
								</span>
							</Badge>
						);
					})}
					{hiddenFileCount > 0 && <OverflowBadge count={hiddenFileCount} />}
				</div>
			) : null}
		</DataGridCell>
	);
}

interface EditorCellProps<TData extends RowData>
	extends DataGridCellProps<TData> {
	children?: React.ReactNode;
}

export function EditorCell<TData extends RowData>({
	children,
	...props
}: EditorCellProps<TData>) {
	const { cell, isEditing, readOnly } = props;
	const meta = cell.column.columnDef.meta;
	const Editor = meta?.editor;
	const value = useCellValue(cell);
	const pendingDraft = isEditing ? cell.table.getEditingDraft() : null;
	const {
		value: draftValue,
		setDraftValue,
		clearDraft,
	} = useCellDraft<unknown>({
		enabled: isEditing,
		fallback: pendingDraft ? pendingDraft.value : value,
		key: value,
	});
	const containerRef = React.useRef<HTMLDivElement>(null);

	const onValueChange = React.useCallback(
		(newValue: unknown) => {
			cell.table.setEditingDraft(newValue);
			setDraftValue(newValue);
		},
		[cell, setDraftValue]
	);

	const onCommit = React.useCallback(() => {
		cell.table.stopEditing();
	}, [cell]);

	const onCancel = React.useCallback(() => {
		cell.table.discardEditingDraft();
		clearDraft();
		cell.table.stopEditing();
	}, [cell, clearDraft]);

	const onOpenChange = React.useCallback(
		(open: boolean, reason: PopoverPrimitive.Root.ChangeEventReason) => {
			if (!open && reason === "escape-key") {
				onCancel();
			} else {
				setCellEditing(cell, open, readOnly);
			}
		},
		[cell, readOnly, onCancel]
	);

	return (
		<DataGridCell<TData>
			{...props}
			onCancel={onCancel}
			onMouseDown={isEditing ? onEditingCellMouseDown : undefined}
			ref={containerRef}
		>
			{Editor ? (
				<CellEditorPopover
					cell={cell}
					className="min-w-(--anchor-width)"
					containerRef={containerRef}
					onKeyDown={onCellEditorKeyDown}
					onOpenChange={onOpenChange}
					open={isEditing}
					readOnly={readOnly}
				>
					<Editor
						onCancel={onCancel}
						onCommit={onCommit}
						onValueChange={onValueChange}
						pendingChar={isEditing ? getPendingChar(cell) : null}
						value={draftValue}
					/>
				</CellEditorPopover>
			) : null}
			{children ?? (
				<span data-slot="data-grid-cell-content" dir="auto">
					{serializeCellValue(value, meta)}
				</span>
			)}
		</DataGridCell>
	);
}

const getOverlapOffset: PopoverPrimitive.Positioner.Props["sideOffset"] = ({
	anchor,
}) => -anchor.height;

interface CellEditorPopoverProps<TData extends RowData>
	extends Omit<
		React.ComponentProps<typeof PopoverContent>,
		"align" | "alignOffset" | "sideOffset"
	> {
	cell: DataGridCellProps<TData>["cell"];
	containerRef: React.RefObject<HTMLDivElement | null>;
	onOpenChange?: (
		open: boolean,
		reason: PopoverPrimitive.Root.ChangeEventReason
	) => void;
	onOpenFocus?: () => void;
	open: boolean;
	overlap?: boolean;
	readOnly: boolean;
}

function CellEditorPopover<TData extends RowData>({
	cell,
	open,
	readOnly,
	containerRef,
	onOpenChange,
	onOpenFocus,
	overlap,
	className,
	...props
}: CellEditorPopoverProps<TData>) {
	const onEditorOpenChange = useStableCallback(
		(nextOpen: boolean, reason: PopoverPrimitive.Root.ChangeEventReason) => {
			if (onOpenChange) {
				onOpenChange(nextOpen, reason);
			} else {
				setCellEditing(cell, nextOpen, readOnly);
			}
		}
	);

	useIsoLayoutEffect(() => {
		if (!(open && overlap)) {
			return;
		}
		const grid = containerRef.current?.closest('[role="grid"]');
		if (!grid) {
			return;
		}

		const { scrollTop, scrollLeft } = grid;
		const onScroll = (event: Event) => {
			if (
				event.target === grid &&
				(grid.scrollTop !== scrollTop || grid.scrollLeft !== scrollLeft)
			) {
				onEditorOpenChange(false, "imperative-action");
			}
		};

		grid.addEventListener("scroll", onScroll, true);
		return () => grid.removeEventListener("scroll", onScroll, true);
	}, [open, overlap, containerRef, onEditorOpenChange]);

	const { onPopoverOpenChange, onFinalFocus } = useCellEditorDismiss({
		containerRef,
		onOpenChange: onEditorOpenChange,
	});

	const onInitialFocus = React.useCallback(() => {
		onOpenFocus?.();
		return false;
	}, [onOpenFocus]);

	return (
		<Popover onOpenChange={onPopoverOpenChange} open={open}>
			<PopoverTrigger
				nativeButton={false}
				render={({ ref }) => (
					<div className="pointer-events-none absolute inset-0" ref={ref} />
				)}
			/>
			<PopoverContent
				align="start"
				aria-label={getColumnLabel(cell.column)}
				className={cn(CELL_EDITOR_CLASS_NAME, className)}
				data-grid-cell-editor=""
				finalFocus={onFinalFocus}
				initialFocus={onOpenFocus ? onInitialFocus : undefined}
				sideOffset={overlap ? getOverlapOffset : 0}
				{...props}
			/>
		</Popover>
	);
}

interface OverflowBadgeProps {
	count: number;
}

function OverflowBadge({ count }: OverflowBadgeProps) {
	return (
		<Badge
			className={cn(CELL_BADGE_CLASS_NAME, "text-muted-foreground")}
			dir="ltr"
			variant="outline"
		>
			+{count}
		</Badge>
	);
}

interface UseEditableTextOptions<TData extends RowData>
	extends DataGridCellProps<TData> {
	parse?: (text: string) => string | null;
}

function useEditableText<TData extends RowData>({
	cell,
	isEditing,
	readOnly,
	parse = parsePlainText,
}: UseEditableTextOptions<TData>) {
	const initialValue = getTextCellValue(useCellValue(cell));
	const { value, setDraftValue, clearDraft } = useCellDraft({
		enabled: isEditing,
		fallback: initialValue,
		key: initialValue,
	});
	const textRef = React.useRef<HTMLDivElement>(null);
	const prevIsEditingRef = React.useRef(false);

	useIsoLayoutEffect(() => {
		const element = textRef.current;
		if (!isEditing && element && element.textContent !== initialValue) {
			element.textContent = initialValue;
		}
	}, [initialValue, isEditing]);

	React.useEffect(() => {
		const wasEditing = prevIsEditingRef.current;
		prevIsEditingRef.current = isEditing;
		const element = textRef.current;
		if (!element) {
			return;
		}

		if (isEditing && !wasEditing) {
			element.focus();

			if (!element.textContent && value) {
				element.textContent = value;
			}

			const pendingChar = getPendingChar(cell);
			if (pendingChar) {
				replaceEditableText(element, pendingChar);
			} else if (element.textContent) {
				moveCaretToEnd(element);
			}
		} else if (!isEditing && wasEditing) {
			element.scrollLeft = 0;
		}
	}, [cell, isEditing, value]);

	const onSave = React.useCallback(
		(options?: StopEditingOptions) => {
			const value = parse(textRef.current?.textContent ?? "");
			if (!readOnly && value !== parse(initialValue)) {
				cell.setValue(value);
			}
			clearDraft();
			cell.table.stopEditing(options);
		},
		[cell, parse, initialValue, readOnly, clearDraft]
	);

	const onBlur = React.useCallback(() => onSave(), [onSave]);

	const onInput = React.useCallback(
		(event: React.InputEvent<HTMLDivElement>) => {
			setDraftValue(event.currentTarget.textContent ?? "");
		},
		[setDraftValue]
	);

	const onCancel = React.useCallback(() => {
		clearDraft();
		const element = textRef.current;
		if (!element) {
			return;
		}
		// Blurring saves the DOM text, so the typed text is undone first.
		element.textContent = initialValue;
		element.blur();
	}, [initialValue, clearDraft]);

	const onKeyDown = React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>) => {
			if (!isEditing) {
				return;
			}
			const edge = getInlineNavigationEdge(event);
			if (!edge) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			moveCaretToEdge(event.currentTarget, edge, event.shiftKey);
		},
		[isEditing]
	);

	return {
		onCancel,
		onCommit: onSave,
		textProps: {
			isEditing,
			label: getColumnLabel(cell.column),
			onBlur,
			onInput,
			onKeyDown,
			ref: textRef,
			value,
		},
		value,
	};
}

function parsePlainText(text: string) {
	return text;
}

function parseUrlText(text: string) {
	return text.trim() || null;
}

interface EditableTextProps extends React.ComponentProps<"div"> {
	isEditing: boolean;
	label: string;
	value: string;
}

function EditableText({
	isEditing,
	label,
	value,
	className,
	...props
}: EditableTextProps) {
	return (
		<div
			aria-label={isEditing ? label : undefined}
			contentEditable={isEditing}
			data-slot="data-grid-cell-content"
			dir="auto"
			role={isEditing ? "textbox" : undefined}
			suppressContentEditableWarning
			tabIndex={-1}
			{...props}
			className={cn(
				"size-full overflow-hidden outline-none",
				{
					"whitespace-nowrap **:inline **:whitespace-nowrap [&_br]:hidden":
						isEditing,
				},
				className
			)}
		>
			{isEditing ? "" : value}
		</div>
	);
}

interface UseCellDraftOptions<TValue> {
	enabled?: boolean;
	fallback: TValue;
	key: unknown;
}

function useCellDraft<TValue>({
	key,
	fallback,
	enabled = true,
}: UseCellDraftOptions<TValue>) {
	const [draft, setDraft] = React.useState<{
		key: unknown;
		value: TValue;
	} | null>(null);
	const value =
		enabled && draft !== null && draft.key === key ? draft.value : fallback;

	const setDraftValue = React.useCallback(
		(newValue: TValue) => setDraft({ key, value: newValue }),
		[key]
	);

	const clearDraft = React.useCallback(() => setDraft(null), []);

	return { clearDraft, setDraftValue, value };
}

interface UseCellEditorDismissOptions {
	containerRef: React.RefObject<HTMLDivElement | null>;
	onOpenChange: (
		open: boolean,
		reason: PopoverPrimitive.Root.ChangeEventReason
	) => void;
}

function useCellEditorDismiss({
	containerRef,
	onOpenChange,
}: UseCellEditorDismissOptions) {
	const onPopoverOpenChange = React.useCallback(
		(open: boolean, eventDetails: PopoverPrimitive.Root.ChangeEventDetails) => {
			const target = getTarget(eventDetails.event);
			if (
				eventDetails.reason === "outside-press" &&
				target instanceof Element &&
				contains(containerRef.current, target)
			) {
				eventDetails.cancel();
				return;
			}
			onOpenChange(open, eventDetails.reason);
		},
		[containerRef, onOpenChange]
	);

	const onFinalFocus = React.useCallback(() => {
		const container = containerRef.current;
		if (
			contains(
				container?.closest('[role="grid"]'),
				activeElement(ownerDocument(container))
			)
		) {
			return false;
		}
		return container;
	}, [containerRef]);

	return { onFinalFocus, onPopoverOpenChange };
}

function setCellEditing<TData extends RowData>(
	cell: DataGridCellProps<TData>["cell"],
	open: boolean,
	readOnly: boolean
) {
	if (open && !readOnly) {
		cell.startEditing();
	} else {
		cell.table.stopEditing();
	}
}

function getPendingChar<TData extends RowData>(
	cell: DataGridCellProps<TData>["cell"]
) {
	return cell.table.getEditingCell()?.pendingChar ?? null;
}

function onEditingCellMouseDown(event: React.MouseEvent) {
	if (
		event.target instanceof Element &&
		contains(event.currentTarget, event.target)
	) {
		event.preventDefault();
	}
}

function onCellEditorKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
	if (event.key === "Tab" || event.key === "Enter") {
		event.stopPropagation();
	}
}

function getInlineNavigationEdge(
	event: React.KeyboardEvent
): "start" | "end" | null {
	if (event.nativeEvent.isComposing || event.altKey) {
		return null;
	}
	if (event.key === "Home") {
		return "start";
	}
	if (event.key === "End") {
		return "end";
	}
	if (event.ctrlKey || event.metaKey) {
		return null;
	}
	if (event.key === "PageUp") {
		return "start";
	}
	if (event.key === "PageDown") {
		return "end";
	}
	return null;
}

function getOptionLabel(options: ColumnSelectOption[], value: string) {
	return options.find((option) => option.value === value)?.label ?? value;
}

function validateFile(
	file: File,
	maxFileSize: number,
	acceptedTypes: string[] | null
): string | null {
	if (maxFileSize && file.size > maxFileSize) {
		return `File size exceeds ${formatFileSize(maxFileSize)}`;
	}
	if (acceptedTypes) {
		const fileExtension = `.${file.name.split(".").pop()}`;
		const isAccepted = acceptedTypes.some((type) => {
			if (type.endsWith("/*")) {
				const baseType = type.slice(0, -2);
				return file.type.startsWith(`${baseType}/`);
			}
			if (type.startsWith(".")) {
				return fileExtension.toLowerCase() === type.toLowerCase();
			}
			return file.type === type;
		});
		if (!isAccepted) {
			return "File type not accepted";
		}
	}
	return null;
}

function useFileDropTarget(onDropFiles: (files: File[]) => void) {
	const [isDragActive, setIsDragActive] = React.useState(false);

	const onDragEnter = React.useCallback((event: React.DragEvent) => {
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer.types.includes("Files")) {
			setIsDragActive(true);
		}
	}, []);

	const onDragLeave = React.useCallback((event: React.DragEvent) => {
		event.preventDefault();
		event.stopPropagation();
		if (getIsDragLeaving(event)) {
			setIsDragActive(false);
		}
	}, []);

	const onDrop = React.useCallback(
		(event: React.DragEvent) => {
			event.preventDefault();
			event.stopPropagation();
			setIsDragActive(false);

			const droppedFiles = Array.from(event.dataTransfer.files);
			if (droppedFiles.length > 0) {
				onDropFiles(droppedFiles);
			}
		},
		[onDropFiles]
	);

	return {
		dropTargetProps: {
			onDragEnter,
			onDragLeave,
			onDragOver: onFileDragOver,
			onDrop,
		},
		isDragActive,
	};
}

function getIsDragLeaving(event: React.DragEvent) {
	const rect = event.currentTarget.getBoundingClientRect();
	const x = event.clientX;
	const y = event.clientY;
	return x <= rect.left || x >= rect.right || y <= rect.top || y >= rect.bottom;
}

function onFileDragOver(event: React.DragEvent) {
	event.preventDefault();
	event.stopPropagation();
}

function toastDangerousUrl() {
	toast.error("Invalid URL", {
		description:
			"URL contains a dangerous protocol (javascript:, data:, vbscript:, or file:)",
	});
}
