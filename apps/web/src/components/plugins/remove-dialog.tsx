"use client";

import {
	Choice,
	type Opens,
	SmallDialog,
} from "@/components/plugins/small-dialog";
import { nameOf } from "@/components/plugins/words";
import { removePlugin } from "@/lib/plugins/host";
import type { PluginRow } from "@/lib/plugins/state";

export function RemoveDialog({
	focusAfter,
	onOpenChange,
	open,
	row,
}: Opens & {
	/** Where the focus goes once the row and its menu are gone. */
	focusAfter: () => HTMLElement | boolean | null;
	row: PluginRow;
}) {
	return (
		<SmallDialog
			description="Takes the plugin out of this workspace"
			finalFocus={focusAfter}
			onOpenChange={onOpenChange}
			open={open}
			title={`Remove ${nameOf(row)}?`}
		>
			<p className="m-0 text-sm">
				Its files, its settings and what it kept on this device are deleted.
				Your pages stay as they are.
			</p>
			<Choice
				action={() => removePlugin(row.id)}
				destructive
				label="Remove"
				onOpenChange={onOpenChange}
			/>
		</SmallDialog>
	);
}
