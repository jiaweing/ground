"use client";

import { type ComponentProps, useEffect, useState } from "react";
import { plugins } from "@/components/app-parts";
import { afterStart } from "@/lib/after-start";
import { usePart } from "@/lib/parts";
import { anyPluginOn } from "@/lib/plugins/state";

/**
 * Where the plugins of a workspace run. What runs them is fetched after the
 * first page is on screen, and only when a plugin is on or the settings open.
 */
export function PluginSlot({
	settings,
	...props
}: ComponentProps<NonNullable<ReturnType<typeof plugins.now>>> & {
	/** Whether the settings are open, where plugins are added and turned on. */
	settings: boolean;
}) {
	const [started, setStarted] = useState(false);
	const { workspace } = props;
	useEffect(() => {
		let live = true;
		if (anyPluginOn(workspace)) {
			afterStart(() => {
				if (live) {
					setStarted(true);
				}
			});
		}
		return () => {
			live = false;
		};
	}, [workspace]);
	const wanted = started || settings;
	const { failed, part: Plugins, retry } = usePart(plugins, wanted);
	// Offline at first: once there is a connection, or when the settings open.
	useEffect(() => {
		if (!failed) {
			return;
		}
		if (!wanted) {
			retry();
			return;
		}
		window.addEventListener("online", retry);
		return () => window.removeEventListener("online", retry);
	}, [failed, retry, wanted]);
	return Plugins ? <Plugins {...props} /> : null;
}
