"use client";

import type {
	DatabaseSchema,
	PropertyDef,
	PropertyValue,
} from "@ground/core/model/database";
import {
	type FilterCondition,
	type FilterGroup,
	type FilterOperator,
	isFilterGroup,
	type Sort,
	type View,
} from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import { Input } from "@ground/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { cn } from "@ground/ui/lib/utils";
import { ArrowUpDown, ListFilter, Plus, X } from "lucide-react";
import { DatePicker } from "@/components/date-picker";
import { optionsOf, valueText } from "@/lib/database-values";

/**
 * Filters and sorts of a database view (docs/design/app-ui.md, Filters and
 * sorts): 320 px popovers with one row per rule, and chips under the view bar
 * once rules are set. Every change goes to the view in the database note.
 */

const OPERATOR_LABEL: Record<FilterOperator, string> = {
	after: "is after",
	before: "is before",
	contains: "contains",
	"ends-with": "ends with",
	equals: "is",
	"greater-or-equal": "is at least",
	"greater-than": "is more than",
	"is-empty": "is empty",
	"is-not-empty": "is not empty",
	"less-or-equal": "is at most",
	"less-than": "is less than",
	"not-contains": "does not contain",
	"not-equals": "is not",
	"on-or-after": "is on or after",
	"on-or-before": "is on or before",
	"starts-with": "starts with",
};

const EMPTY_CHECKS: FilterOperator[] = ["is-empty", "is-not-empty"];

/** The operators that make sense for a type of property, the default first. */
export const operatorsFor = (property: PropertyDef): FilterOperator[] => {
	switch (property.type) {
		case "number":
			return [
				"equals",
				"not-equals",
				"greater-than",
				"less-than",
				"greater-or-equal",
				"less-or-equal",
				...EMPTY_CHECKS,
			];
		case "select":
		case "status":
			return ["equals", "not-equals", ...EMPTY_CHECKS];
		case "multi-select":
		case "relation":
			return ["contains", "not-contains", ...EMPTY_CHECKS];
		case "date":
			return [
				"equals",
				"before",
				"after",
				"on-or-before",
				"on-or-after",
				...EMPTY_CHECKS,
			];
		case "checkbox":
			return ["equals"];
		default:
			return [
				"contains",
				"not-contains",
				"equals",
				"not-equals",
				"starts-with",
				"ends-with",
				...EMPTY_CHECKS,
			];
	}
};

/** The value a new rule on this property starts with. */
const startValue = (property: PropertyDef): PropertyValue => {
	if (property.type === "checkbox") {
		return true;
	}
	return optionsOf(property)[0]?.name ?? "";
};

const conditionFor = (property: PropertyDef): FilterCondition => ({
	operator: operatorsFor(property)[0] ?? "equals",
	property: property.id,
	value: startValue(property),
});

/** "State is not Done", as a chip reads. */
export const conditionText = (
	condition: FilterCondition,
	property: PropertyDef
): string => {
	const operator = OPERATOR_LABEL[condition.operator];
	if (EMPTY_CHECKS.includes(condition.operator)) {
		return `${property.name} ${operator}`;
	}
	if (property.type === "checkbox") {
		return `${property.name} ${condition.value === true ? "is ticked" : "is not ticked"}`;
	}
	const value = valueText(property, condition.value ?? null);
	return `${property.name} ${operator} ${value}`.trim();
};

/** Top level rules, and how many nested groups ride along unedited. */
const rulesOf = (
	filter: FilterGroup | null
): { conditions: FilterCondition[]; nested: FilterGroup[] } => {
	const conditions: FilterCondition[] = [];
	const nested: FilterGroup[] = [];
	for (const node of filter?.conditions ?? []) {
		if (isFilterGroup(node)) {
			nested.push(node);
		} else {
			conditions.push(node);
		}
	}
	return { conditions, nested };
};

const withRules = (
	filter: FilterGroup | null,
	conditions: FilterCondition[],
	op?: FilterGroup["op"]
): FilterGroup | null => {
	const { nested } = rulesOf(filter);
	const all = [...conditions, ...nested];
	return all.length > 0
		? { conditions: all, op: op ?? filter?.op ?? "and" }
		: null;
};

function ValueInput({
	condition,
	onChange,
	property,
}: {
	condition: FilterCondition;
	onChange: (value: PropertyValue) => void;
	property: PropertyDef;
}) {
	if (EMPTY_CHECKS.includes(condition.operator)) {
		return null;
	}
	const options = optionsOf(property);
	if (property.type === "checkbox") {
		return (
			<Select
				items={[
					{ label: "Ticked", value: "true" },
					{ label: "Not ticked", value: "false" },
				]}
				onValueChange={(next) => onChange(next === "true")}
				value={condition.value === true ? "true" : "false"}
			>
				<SelectTrigger aria-label="Value" className="h-8">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value="true">Ticked</SelectItem>
					<SelectItem value="false">Not ticked</SelectItem>
				</SelectContent>
			</Select>
		);
	}
	if (options.length > 0) {
		return (
			<Select
				onValueChange={(next) => onChange(next ?? "")}
				value={String(condition.value ?? "")}
			>
				<SelectTrigger aria-label="Value" className="h-8">
					<SelectValue placeholder="Pick a value" />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.id} value={option.name}>
							{option.name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		);
	}
	if (property.type === "date") {
		return (
			<DatePicker
				className="h-8"
				label={property.name}
				onChange={onChange}
				value={String(condition.value ?? "")}
			/>
		);
	}
	return (
		<Input
			aria-label="Value"
			className="h-8"
			onChange={(event) => {
				const text = event.target.value;
				onChange(
					property.type === "number" && text !== "" ? Number(text) : text
				);
			}}
			placeholder="Value"
			type={property.type === "number" ? "number" : "text"}
			value={String(condition.value ?? "")}
		/>
	);
}

function PropertySelect({
	label,
	onChange,
	properties,
	value,
}: {
	label: string;
	onChange: (property: PropertyDef) => void;
	properties: PropertyDef[];
	value: string;
}) {
	return (
		<Select
			items={properties.map((property) => ({
				label: property.name,
				value: property.id,
			}))}
			onValueChange={(id) => {
				const property = properties.find((item) => item.id === id);
				if (property) {
					onChange(property);
				}
			}}
			value={value}
		>
			<SelectTrigger aria-label={label} className="h-8">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{properties.map((property) => (
					<SelectItem key={property.id} value={property.id}>
						{property.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function RemoveButton({
	label,
	onClick,
}: {
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			aria-label={label}
			className="shrink-0"
			onClick={onClick}
			size="icon-sm"
			variant="ghost"
		>
			<X />
		</Button>
	);
}

/** The Filter button and its popover. */
export function FilterMenu({
	onChange,
	onOpenChange,
	open,
	schema,
	view,
}: {
	onChange: (filter: FilterGroup | null) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	schema: DatabaseSchema;
	view: View;
}) {
	const { conditions, nested } = rulesOf(view.filter);
	const byId = new Map(schema.properties.map((p) => [p.id, p]));
	const [first] = schema.properties;
	const change = (index: number, next: FilterCondition | null) => {
		const list = conditions.flatMap((item, at) => {
			if (at !== index) {
				return [item];
			}
			return next ? [next] : [];
		});
		onChange(withRules(view.filter, list));
	};
	return (
		<Popover onOpenChange={onOpenChange} open={open}>
			<PopoverTrigger
				render={
					<Button
						className={cn(conditions.length > 0 && "text-brand")}
						size="sm"
						variant="ghost"
					/>
				}
			>
				<ListFilter />
				<span className="max-md:sr-only">Filter</span>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-80 gap-3">
				<PopoverTitle className="text-sm">Filters</PopoverTitle>
				{conditions.length + nested.length > 1 ? (
					<Select
						items={[
							{ label: "Rows match all rules", value: "and" },
							{ label: "Rows match any rule", value: "or" },
						]}
						onValueChange={(op) =>
							onChange(
								withRules(view.filter, conditions, op === "or" ? "or" : "and")
							)
						}
						value={view.filter?.op ?? "and"}
					>
						<SelectTrigger aria-label="Match" className="h-8">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="and">Rows match all rules</SelectItem>
							<SelectItem value="or">Rows match any rule</SelectItem>
						</SelectContent>
					</Select>
				) : null}
				{conditions.map((condition, index) => {
					const property = byId.get(condition.property);
					if (!property) {
						return null;
					}
					return (
						<div
							className="flex flex-col gap-1.5 rounded-2xl bg-muted/50 p-2"
							// biome-ignore lint/suspicious/noArrayIndexKey: rules have no id and keep their place
							key={index}
						>
							<div className="flex items-center gap-1.5">
								<PropertySelect
									label="Property"
									onChange={(next) => change(index, conditionFor(next))}
									properties={schema.properties}
									value={property.id}
								/>
								<RemoveButton
									label="Remove rule"
									onClick={() => change(index, null)}
								/>
							</div>
							<div className="flex items-center gap-1.5">
								<Select
									items={operatorsFor(property).map((operator) => ({
										label: OPERATOR_LABEL[operator],
										value: operator,
									}))}
									onValueChange={(operator) => {
										if (operator) {
											change(index, { ...condition, operator });
										}
									}}
									value={condition.operator}
								>
									<SelectTrigger aria-label="Condition" className="h-8">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{operatorsFor(property).map((operator) => (
											<SelectItem key={operator} value={operator}>
												{OPERATOR_LABEL[operator]}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<ValueInput
									condition={condition}
									onChange={(value) => change(index, { ...condition, value })}
									property={property}
								/>
							</div>
						</div>
					);
				})}
				{nested.length > 0 ? (
					<p className="text-muted-foreground text-xs">
						{nested.length === 1
							? "One group of rules from the file also applies."
							: `${nested.length} groups of rules from the file also apply.`}
					</p>
				) : null}
				{first ? (
					<div className="flex [--drawer-foot:1rem]" data-phone-drawer="footer">
						<Button
							onClick={() =>
								onChange(
									withRules(view.filter, [...conditions, conditionFor(first)])
								)
							}
							size="sm"
							variant="outline"
						>
							<Plus />
							Add filter
						</Button>
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

/** The Sort button and its popover. */
export function SortMenu({
	onChange,
	onOpenChange,
	open,
	schema,
	view,
}: {
	onChange: (sorts: Sort[]) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	schema: DatabaseSchema;
	view: View;
}) {
	const byId = new Map(schema.properties.map((p) => [p.id, p]));
	const sorts = view.sorts.filter((sort) => byId.has(sort.property));
	const unused = schema.properties.filter(
		(property) => !sorts.some((sort) => sort.property === property.id)
	);
	const change = (index: number, next: Sort | null) =>
		onChange(
			sorts.flatMap((item, at) => {
				if (at !== index) {
					return [item];
				}
				return next ? [next] : [];
			})
		);
	return (
		<Popover onOpenChange={onOpenChange} open={open}>
			<PopoverTrigger
				render={
					<Button
						className={cn(sorts.length > 0 && "text-brand")}
						size="sm"
						variant="ghost"
					/>
				}
			>
				<ArrowUpDown />
				<span className="max-md:sr-only">Sort</span>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-80 gap-3">
				<PopoverTitle className="text-sm">Sorts</PopoverTitle>
				{sorts.map((sort, index) => (
					<div className="flex items-center gap-1.5" key={sort.property}>
						<PropertySelect
							label="Property"
							onChange={(next) => change(index, { ...sort, property: next.id })}
							properties={schema.properties.filter(
								(property) =>
									property.id === sort.property ||
									!sorts.some((item) => item.property === property.id)
							)}
							value={sort.property}
						/>
						<Select
							items={[
								{ label: "Ascending", value: "asc" },
								{ label: "Descending", value: "desc" },
							]}
							onValueChange={(direction) =>
								change(index, {
									...sort,
									direction: direction === "desc" ? "desc" : "asc",
								})
							}
							value={sort.direction}
						>
							<SelectTrigger
								aria-label="Direction"
								className="h-8 w-32 shrink-0 max-md:w-auto"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="asc">Ascending</SelectItem>
								<SelectItem value="desc">Descending</SelectItem>
							</SelectContent>
						</Select>
						<RemoveButton
							label="Remove sort"
							onClick={() => change(index, null)}
						/>
					</div>
				))}
				{unused[0] ? (
					<div className="flex [--drawer-foot:1rem]" data-phone-drawer="footer">
						<Button
							onClick={() =>
								onChange([
									...sorts,
									{ direction: "asc", property: (unused[0] as PropertyDef).id },
								])
							}
							size="sm"
							variant="outline"
						>
							<Plus />
							Add sort
						</Button>
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

/** Set rules as chips under the view bar; a click opens the popover that edits them. */
export function RuleChips({
	onOpenFilter,
	onOpenSort,
	schema,
	view,
}: {
	onOpenFilter: () => void;
	onOpenSort: () => void;
	schema: DatabaseSchema;
	view: View;
}) {
	const byId = new Map(schema.properties.map((p) => [p.id, p]));
	const { conditions, nested } = rulesOf(view.filter);
	const chips: { key: string; open: () => void; text: string }[] = [];
	for (const [index, condition] of conditions.entries()) {
		const property = byId.get(condition.property);
		if (property) {
			chips.push({
				key: `f${index}`,
				open: onOpenFilter,
				text: conditionText(condition, property),
			});
		}
	}
	if (nested.length > 0) {
		chips.push({
			key: "nested",
			open: onOpenFilter,
			text:
				nested.length === 1
					? "1 group of rules"
					: `${nested.length} groups of rules`,
		});
	}
	for (const sort of view.sorts) {
		const property = byId.get(sort.property);
		if (property) {
			chips.push({
				key: `s${sort.property}`,
				open: onOpenSort,
				text: `${property.name} ${sort.direction === "asc" ? "ascending" : "descending"}`,
			});
		}
	}
	if (chips.length === 0) {
		return null;
	}
	const joiner = view.filter?.op === "or" && conditions.length > 1;
	return (
		<div className="flex gap-1.5 overflow-x-auto pb-2 [scrollbar-width:none]">
			{chips.map((chip) => (
				<button
					className="h-7 shrink-0 rounded-full bg-muted px-3 text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:outline-none"
					key={chip.key}
					onClick={chip.open}
					type="button"
				>
					{joiner && chip.key.startsWith("f") && chip.key !== "f0" ? "or " : ""}
					{chip.text}
				</button>
			))}
		</div>
	);
}
