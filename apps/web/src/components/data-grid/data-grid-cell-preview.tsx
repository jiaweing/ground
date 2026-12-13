import { badgeVariants } from "@ground/ui/components/badge";

import { cn } from "@ground/ui/lib/utils";
import type {
	Cell,
	ColumnPinningPosition,
	RowData,
} from "@tanstack/react-table";
import { Check } from "lucide-react";
import type * as React from "react";
import { useCellValue } from "@/components/data-grid/data-grid-cell";
import { getBadgeOverflow } from "@/hooks/use-badge-overflow";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { RowHeightValue } from "@/lib/data-grid-types";
import {
	CELL_TINTS,
	formatDateForDisplay,
	formatNumberForDisplay,
	getBooleanCellValue,
	getCellLayoutStyle,
	getDateCellValue,
	getFileIcon,
	getFilesCellValue,
	getLineCount,
	getNumberCellValue,
	getOptionCellValue,
	getOptionsCellValue,
	getTextCellValue,
	getUrlHref,
	parseLocalDate,
} from "@/lib/data-grid-utils";

const BADGE_CLASS_NAME = cn(
	badgeVariants({ variant: "secondary" }),
	"mt-0.5 mb-px h-4.25 px-1.5 py-0"
);
const OVERFLOW_BADGE_CLASS_NAME = cn(
	badgeVariants({ variant: "outline" }),
	"mt-0.5 mb-px h-4.25 px-1.5 py-0 text-muted-foreground"
);
const BADGE_LIST_CLASS_NAME =
	"flex flex-wrap content-start items-center gap-x-1 overflow-hidden";

const LINE_CLAMP_CLASS_NAMES: Record<RowHeightValue, string> = {
	"extra-tall": "line-clamp-4",
	medium: "line-clamp-2",
	short: "block truncate",
	tall: "line-clamp-3",
};

interface DataGridCellPreviewProps<TData extends RowData> {
	cell: Cell<DataGridFeatures, TData>;
	columnIndex: number;
	grow: boolean;
	isActiveSearchMatch: boolean;
	isSearchMatch: boolean;
	isSelected: boolean;
	pinned: ColumnPinningPosition;
	pinnedOffset: number;
	readOnly: boolean;
	rowHeight: RowHeightValue;
	showEndBorder: boolean;
	showStartBorder: boolean;
	width: number;
}

export function DataGridCellPreview<TData extends RowData>({
	cell,
	columnIndex,
	width,
	rowHeight,
	isSelected,
	isSearchMatch,
	isActiveSearchMatch,
	readOnly,
	pinned,
	pinnedOffset,
	grow,
	showStartBorder,
	showEndBorder,
}: DataGridCellPreviewProps<TData>) {
	const value = useCellValue(cell);
	const { className, content } = getPreviewContent({
		cell,
		rowHeight,
		value,
		width,
	});
	const columnId = cell.column.id;
	const isTinted = isSelected || isSearchMatch || isActiveSearchMatch;

	return (
		<div
			aria-colindex={columnIndex + 1}
			aria-readonly={readOnly || undefined}
			aria-selected={isSelected}
			className={cn(
				"h-full cursor-default px-2 pt-1.75 pb-2 text-start text-sm",
				className,
				{
					"bg-background": !isTinted,
					"border-e": showEndBorder,
					"border-s": showStartBorder,
					grow,
					[CELL_TINTS.tinted]: isTinted,
					[CELL_TINTS.selected]: isSelected,
					[CELL_TINTS.activeSearchMatch]: isActiveSearchMatch && !isSelected,
					[CELL_TINTS.searchMatch]:
						isSearchMatch && !isActiveSearchMatch && !isSelected,
					[CELL_TINTS.darkActiveSearchMatch]: isActiveSearchMatch,
					[CELL_TINTS.darkSearchMatch]: isSearchMatch && !isActiveSearchMatch,
				}
			)}
			data-column-id={columnId}
			data-preview=""
			data-row-id={cell.row.id}
			data-slot="data-grid-cell"
			role="gridcell"
			style={getCellLayoutStyle({ pinned, pinnedOffset, width })}
		>
			{content}
		</div>
	);
}

function getPreviewContent<TData extends RowData>({
	cell,
	value,
	width,
	rowHeight,
}: Pick<DataGridCellPreviewProps<TData>, "cell" | "width" | "rowHeight"> & {
	value: unknown;
}): {
	className?: string;
	content: React.ReactNode;
} {
	const meta = cell.column.columnDef.meta;
	const lineClampClassName = cn(
		"wrap-anywhere w-fit max-w-full",
		LINE_CLAMP_CLASS_NAMES[rowHeight]
	);

	switch (meta?.variant) {
		case "boolean": {
			const isChecked = getBooleanCellValue(value);

			if (meta.control === "switch") {
				return {
					className: "flex justify-center pt-2.5",
					content: (
						<span
							className="group inline-flex h-[14px] w-[24px] shrink-0 items-center rounded-full border border-transparent data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80"
							data-checked={isChecked ? "" : undefined}
							data-unchecked={isChecked ? undefined : ""}
						>
							<span className="block size-3 rounded-full bg-background group-data-checked:translate-x-[calc(100%-2px)] rtl:group-data-checked:-translate-x-[calc(100%-2px)] dark:group-data-checked:bg-primary-foreground dark:group-data-unchecked:bg-foreground" />
						</span>
					),
				};
			}

			return {
				className: "flex justify-center pt-2.5",
				content: (
					<span
						className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-primary data-checked:bg-primary data-checked:text-primary-foreground dark:bg-input/30 dark:data-checked:bg-primary [&>svg]:size-3.5"
						data-checked={isChecked ? "" : undefined}
					>
						{isChecked ? <Check /> : null}
					</span>
				),
			};
		}
		case "select": {
			const selectedValue = getOptionCellValue(value);
			const label =
				meta.options.find((option) => option.value === selectedValue)?.label ??
				selectedValue;

			return {
				content: label ? (
					<span
						className={cn(
							BADGE_CLASS_NAME,
							"h-auto whitespace-pre-wrap",
							lineClampClassName
						)}
						dir="auto"
					>
						{label}
					</span>
				) : null,
			};
		}
		case "multi-select": {
			const values = getOptionsCellValue(value);
			if (values.length === 0) {
				return { content: null };
			}

			const labels = values.map(
				(item) =>
					meta.options.find((option) => option.value === item)?.label ?? item
			);
			const { visibleItems, hiddenCount } = getBadgeOverflow({
				containerWidth: width,
				getLabel: (label) => label,
				items: labels,
				lineCount: getLineCount(rowHeight),
			});

			return {
				className: BADGE_LIST_CLASS_NAME,
				content: (
					<>
						{visibleItems.map((label, index) => (
							<span
								className={cn(
									BADGE_CLASS_NAME,
									"max-w-full",
									hiddenCount > 0 &&
										index === visibleItems.length - 1 &&
										"max-w-[calc(100%-2.75rem)]"
								)}
								key={values[index]}
							>
								<span className="truncate" dir="auto">
									{label}
								</span>
							</span>
						))}
						{hiddenCount > 0 && (
							<span className={OVERFLOW_BADGE_CLASS_NAME} dir="ltr">
								+{hiddenCount}
							</span>
						)}
					</>
				),
			};
		}
		case "file": {
			const files = getFilesCellValue(value);
			if (files.length === 0) {
				return { content: null };
			}

			const { visibleItems, hiddenCount } = getBadgeOverflow({
				cacheKeyPrefix: "file",
				containerWidth: width,
				getLabel: (file) => file.name,
				iconSize: 12,
				items: files,
				lineCount: getLineCount(rowHeight),
				maxWidth: 100,
			});

			return {
				className: BADGE_LIST_CLASS_NAME,
				content: (
					<>
						{visibleItems.map((file) => {
							const FileIcon = getFileIcon(file.type);
							return (
								<span className={cn(BADGE_CLASS_NAME, "gap-1")} key={file.id}>
									{FileIcon && <FileIcon className="size-3 shrink-0" />}
									<span className="max-w-25 truncate" dir="auto">
										{file.name}
									</span>
								</span>
							);
						})}
						{hiddenCount > 0 && (
							<span className={OVERFLOW_BADGE_CLASS_NAME} dir="ltr">
								+{hiddenCount}
							</span>
						)}
					</>
				),
			};
		}
		case "date": {
			const date = getDateCellValue(value);
			return {
				content: (
					<div
						className={cn(lineClampClassName, "data-invalid:text-destructive")}
						data-invalid={date && !parseLocalDate(date) ? "" : undefined}
						dir="auto"
					>
						{formatDateForDisplay(date)}
					</div>
				),
			};
		}
		case "url": {
			const url = getTextCellValue(value);
			if (!url) {
				return { content: null };
			}

			return {
				content: (
					<div
						className={cn("size-full overflow-hidden", lineClampClassName)}
						dir="auto"
					>
						<span
							className="truncate text-primary underline decoration-primary/30 underline-offset-2 data-invalid:text-destructive data-invalid:decoration-destructive/50"
							data-invalid={getUrlHref(url) ? undefined : ""}
						>
							{url}
						</span>
					</div>
				),
			};
		}
		case "number": {
			const number = getNumberCellValue(value);
			return {
				content: (
					<div className={cn(lineClampClassName, "tabular-nums")} dir="auto">
						{number === null ? "" : formatNumberForDisplay(number, meta.format)}
					</div>
				),
			};
		}
		default:
			return {
				content: (
					<div className={lineClampClassName} dir="auto">
						{getTextCellValue(value)}
					</div>
				),
			};
	}
}
