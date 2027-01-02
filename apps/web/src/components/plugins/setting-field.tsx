"use client";

import type { Setting } from "@ground/plugin-api/manifest";
import { Input } from "@ground/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { Switch } from "@ground/ui/components/switch";
import { useId, useState } from "react";

export type Value = boolean | number | string;

/** The control of one setting. Its label is beside it and names `id`. */
export function SettingField({
	id,
	onChange,
	setting,
	value,
}: {
	id: string;
	onChange: (value: Value) => void;
	setting: Setting;
	value: Value | undefined;
}) {
	switch (setting.type) {
		case "number":
			return (
				<NumberField
					id={id}
					onChange={onChange}
					setting={setting}
					start={Number(value)}
				/>
			);
		case "select":
			return (
				<Select
					items={setting.options}
					onValueChange={(next) => {
						if (next !== null) {
							onChange(next);
						}
					}}
					value={String(value)}
				>
					<SelectTrigger className="h-8 w-48" id={id}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{setting.options.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		case "toggle":
			return (
				<Switch checked={value === true} id={id} onCheckedChange={onChange} />
			);
		default:
			return (
				<Input
					className="w-48"
					id={id}
					onChange={(event) => onChange(event.target.value)}
					value={String(value)}
				/>
			);
	}
}

const rangeOf = (min: number, max: number): string => {
	if (Number.isFinite(min) && Number.isFinite(max)) {
		return `Type a number from ${min} to ${max}.`;
	}
	if (Number.isFinite(min)) {
		return `Type a number, ${min} or more.`;
	}
	return Number.isFinite(max)
		? `Type a number, ${max} or less.`
		: "Type a number.";
};

/** Keeps what is typed, and passes on only a number the plugin can use. */
function NumberField({
	id,
	onChange,
	setting,
	start,
}: {
	id: string;
	onChange: (value: number) => void;
	setting: Extract<Setting, { type: "number" }>;
	start: number;
}) {
	const {
		max = Number.POSITIVE_INFINITY,
		min = Number.NEGATIVE_INFINITY,
	} = setting;
	const errorId = useId();
	const [typed, setTyped] = useState(String(start));
	const fits = (text: string): boolean => {
		const number = Number(text);
		return (
			text.trim() !== "" &&
			// 1e999 reads as Infinity, which cannot be kept.
			Number.isFinite(number) &&
			number >= min &&
			number <= max
		);
	};
	const wrong = !fits(typed);
	return (
		<>
			<Input
				aria-describedby={wrong ? errorId : undefined}
				aria-invalid={wrong}
				autoComplete="off"
				className="w-28"
				id={id}
				// The number keys of a phone have no minus.
				inputMode={min < 0 ? "text" : "decimal"}
				onChange={(event) => {
					setTyped(event.target.value);
					if (fits(event.target.value)) {
						onChange(Number(event.target.value));
					}
				}}
				value={typed}
			/>
			{wrong ? (
				<p
					className="m-0 w-full text-[13px] text-destructive"
					id={errorId}
					role="alert"
				>
					{rangeOf(min, max)}
				</p>
			) : null}
		</>
	);
}
