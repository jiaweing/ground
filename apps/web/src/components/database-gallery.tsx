"use client";

import type { DatabaseSchema } from "@ground/core/model/database";
import type { View } from "@ground/core/model/view";
import { plainLines } from "@ground/core/text/search";
import { Button } from "@ground/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import { FileText, MoreHorizontal, Plus } from "lucide-react";
import { shownProperties } from "@/components/database-board";
import { PropertyValueView } from "@/components/database-value";
import { COVER_FILL } from "@/components/page-header";
import { PageIconGlyph, useWorkspaceImage } from "@/components/page-icon";
import { isEmptyValue, rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/pages";

/**
 * A gallery view (docs/design/app-ui.md, Gallery): a card per row with its
 * cover on top. A row without a cover shows the start of its text there, and
 * an empty one its icon.
 */

/** Lines of text a card without a cover shows at most. */
const LINES = 6;

/** The first lines of a row's text; not its title again when it starts with that. */
const previewOf = (row: DatabaseRow): string => {
	const lines = plainLines(row.intro);
	const own = lines[0] === row.title ? lines.slice(1) : lines;
	return own.slice(0, LINES).join("\n");
};

function CardTop({ row }: { row: DatabaseRow }) {
	const { cover } = row;
	const url = useWorkspaceImage(cover?.kind === "image" ? cover.src : null);
	const preview = cover ? "" : previewOf(row);
	return (
		<div
			className={cn(
				"flex h-28 items-center justify-center overflow-hidden rounded-xl md:h-36",
				cover?.kind === "color" ? COVER_FILL[cover.color] : "bg-background"
			)}
			data-card-top={cover?.kind ?? (preview ? "text" : "icon")}
		>
			{url && cover?.kind === "image" ? (
				// biome-ignore lint/performance/noImgElement: a blob URL from the workspace folder, which next/image cannot load
				<img
					alt=""
					className="size-full object-cover"
					draggable={false}
					height={144}
					loading="lazy"
					src={url}
					style={{ objectPosition: `center ${cover.offsetY * 100}%` }}
					width={256}
				/>
			) : null}
			{preview ? (
				<p className="line-clamp-6 w-full self-start whitespace-pre-line px-3 py-2.5 text-muted-foreground text-xs leading-4.5 [overflow-wrap:anywhere]">
					{preview}
				</p>
			) : null}
			{cover || preview ? null : <RowIcon className="size-8" row={row} />}
		</div>
	);
}

function RowIcon({ className, row }: { className: string; row: DatabaseRow }) {
	return row.icon ? (
		<PageIconGlyph className={cn(className, "text-3xl")} icon={row.icon} />
	) : (
		<FileText
			aria-hidden
			className={cn(className, "text-muted-foreground/60")}
			strokeWidth={1.5}
		/>
	);
}

export function DatabaseGallery({
	onCreate,
	onOpenRow,
	onTrash,
	rows,
	schema,
	view,
}: {
	onCreate: () => void;
	onOpenRow: (path: string) => void;
	onTrash: (path: string) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	view: View;
}) {
	const properties = shownProperties(schema, view, null);
	return (
		<div className="mb-6 flex flex-col gap-2">
			<ul className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] md:gap-3">
				{rows.map((row) => (
					<li
						className="group/card relative flex min-w-0 flex-col gap-2 rounded-2xl bg-muted p-1.5 transition-colors [contain-intrinsic-size:auto_15rem] [content-visibility:auto] has-[>button:hover]:bg-accent"
						key={row.path}
					>
						<CardTop row={row} />
						<div className="flex min-w-0 flex-col gap-1.5 px-1.5 pb-1.5">
							<span className="line-clamp-2 font-medium text-sm [overflow-wrap:anywhere]">
								{row.cover && row.icon ? (
									<PageIconGlyph
										className="mr-1.5 inline-flex size-4 align-[-2px] text-sm"
										icon={row.icon}
									/>
								) : null}
								{row.title}
							</span>
							{properties.map((property) => {
								const value = rowValue(row, property);
								return isEmptyValue(value) ? null : (
									<span
										className={cn(
											"flex min-w-0 text-muted-foreground text-xs",
											property.type === "url" && "relative z-1"
										)}
										key={property.id}
									>
										<PropertyValueView property={property} value={value} />
									</span>
								);
							})}
						</div>
						{/* The whole card opens the row; its links and menu sit above this button. */}
						<button
							aria-label={`Open ${row.title}`}
							className="absolute inset-0 rounded-2xl outline-none focus-visible:bg-foreground/5"
							onClick={() => onOpenRow(row.path)}
							type="button"
						/>
						<DropdownMenu>
							<DropdownMenuTrigger
								aria-label={`More for ${row.title}`}
								className="absolute top-3 right-3 z-1 flex size-7 items-center justify-center rounded-lg bg-popover/80 text-foreground opacity-0 pointer-coarse:opacity-100 backdrop-blur-sm transition-opacity hover:bg-popover focus-visible:opacity-100 group-hover/card:opacity-100 data-popup-open:opacity-100"
							>
								<MoreHorizontal className="size-4" />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-44">
								<DropdownMenuItem onClick={() => onOpenRow(row.path)}>
									Open
								</DropdownMenuItem>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									onClick={() => onTrash(row.path)}
									variant="destructive"
								>
									Move to trash
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</li>
				))}
			</ul>
			<Button
				className="justify-start self-start text-muted-foreground"
				onClick={onCreate}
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
