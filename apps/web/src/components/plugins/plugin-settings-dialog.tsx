"use client";

import type { Setting } from "@ground/plugin-api/manifest";
import { useId, useState } from "react";
import { toast } from "sonner";
import { SettingField, type Value } from "@/components/plugins/setting-field";
import { type Opens, SmallDialog } from "@/components/plugins/small-dialog";
import { words } from "@/components/plugins/words";
import { changeSettings } from "@/lib/plugins/host";
import type { PluginRow } from "@/lib/plugins/state";

/** The settings a plugin lists in its manifest. Each is kept as it changes. */
export function PluginSettingsDialog({
	onOpenChange,
	open,
	row: { id, manifest, values: start },
}: Opens & { row: PluginRow }) {
	const [values, setValues] = useState(start);
	if (!manifest) {
		return null;
	}
	const change = (key: string, value: Value) => {
		const next = { ...values, [key]: value };
		setValues(next);
		changeSettings(id, next).catch((cause) => toast.error(words(cause)));
	};
	return (
		<SmallDialog
			description={`Settings of the plugin ${manifest.name}`}
			onOpenChange={onOpenChange}
			open={open}
			title={`${manifest.name} settings`}
		>
			{manifest.settings.map((setting) => (
				<SettingRow
					key={setting.key}
					onChange={(value) => change(setting.key, value)}
					setting={setting}
					value={values[setting.key]}
				/>
			))}
		</SmallDialog>
	);
}

function SettingRow({
	onChange,
	setting,
	value,
}: {
	onChange: (value: Value) => void;
	setting: Setting;
	value: Value | undefined;
}) {
	const id = useId();
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
			<label
				className="min-w-0 flex-1 basis-40 font-medium text-sm [overflow-wrap:anywhere]"
				htmlFor={id}
			>
				{setting.label}
			</label>
			<SettingField
				id={id}
				onChange={onChange}
				setting={setting}
				value={value}
			/>
		</div>
	);
}
