"use client";

import type { PropertyDef, PropertyValue } from "@ground/core/model/database";
import { cn } from "@ground/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import {
	CHIP_COLOR,
	DOT_COLOR,
	isEmptyValue,
	optionColor,
	valueText,
} from "@/lib/database-values";

const SCHEME = /^https?:\/\//;

/** One option as a chip: its colour fill, and a dot for status (app-ui.md, Property values). */
export function OptionChip({
	name,
	property,
}: {
	name: string;
	property: PropertyDef;
}) {
	const color = optionColor(property, name);
	return (
		<span
			className={cn(
				"inline-flex h-5 max-w-full shrink-0 items-center gap-1.5 truncate rounded-sm px-1.5 text-xs",
				CHIP_COLOR[color]
			)}
		>
			{property.type === "status" ? (
				<span
					aria-hidden
					className={cn("size-1.5 shrink-0 rounded-full", DOT_COLOR[color])}
				/>
			) : null}
			<span className="truncate">{name}</span>
		</span>
	);
}

/**
 * A property's value as cards and lists show it: chips for select types, a
 * tick with the name for a checkbox, a link for a URL, else text. Empty values
 * render nothing.
 */
export function PropertyValueView({
	property,
	value,
}: {
	property: PropertyDef;
	value: PropertyValue;
}) {
	if (isEmptyValue(value)) {
		return null;
	}
	switch (property.type) {
		case "select":
		case "status":
		case "multi-select": {
			const names = Array.isArray(value) ? value : [String(value)];
			return (
				<span className="flex min-w-0 flex-wrap gap-1">
					{names.map((name) => (
						<OptionChip key={name} name={name} property={property} />
					))}
				</span>
			);
		}
		case "checkbox":
			return (
				<span className="inline-flex items-center gap-1 truncate">
					<CheckIcon aria-hidden className="size-3.5 shrink-0" />
					{property.name}
				</span>
			);
		case "url":
			return (
				<a
					className="truncate underline-offset-2 hover:underline"
					href={String(value)}
					onClick={(event) => event.stopPropagation()}
					rel="noopener noreferrer"
					target="_blank"
				>
					{String(value).replace(SCHEME, "")}
				</a>
			);
		default:
			return <span className="truncate">{valueText(property, value)}</span>;
	}
}
