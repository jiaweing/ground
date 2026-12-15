"use client";

import type { DatabaseSchema } from "@ground/core/model/database";
import type { View } from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import { FileText, Plus } from "lucide-react";
import { shownProperties } from "@/components/database-board";
import { PropertyValueView } from "@/components/database-value";
import { isEmptyValue, rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/workspace";

/**
 * A list view (docs/design/app-ui.md, List): one 36 px line per row with
 * its title and up to three properties on the right. A click opens the row.
 */
export function DatabaseList({
	onCreate,
	onOpenRow,
	rows,
	schema,
	view,
}: {
	onCreate: () => void;
	onOpenRow: (path: string) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	view: View;
}) {
	const properties = shownProperties(schema, view, null);
	return (
		<div className="mb-6 flex flex-col">
			<ul className="flex flex-col">
				{rows.map((row) => (
					<li className="relative" key={row.path}>
						<button
							className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
							onClick={() => onOpenRow(row.path)}
							type="button"
						>
							<FileText
								aria-hidden
								className="size-4 shrink-0 text-muted-foreground"
							/>
							<span className="min-w-0 flex-1 truncate">{row.title}</span>
							<span className="flex min-w-0 shrink items-center justify-end gap-3 text-[13px] text-muted-foreground max-md:hidden">
								{properties.map((property) => {
									const value = rowValue(row, property);
									return isEmptyValue(value) ||
										property.type === "url" ? null : (
										<span className="flex min-w-0 max-w-48" key={property.id}>
											<PropertyValueView property={property} value={value} />
										</span>
									);
								})}
							</span>
						</button>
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
