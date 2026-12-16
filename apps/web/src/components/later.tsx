"use client";

import { type ComponentType, useEffect, useState } from "react";
import { toast } from "sonner";
import type { Part } from "@/lib/parts";

interface Opens {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

/**
 * A dialog or panel from a part of its own. It mounts closed and then opens,
 * so it comes in with the same motion as one that was there from the start,
 * and it stays mounted after, so it keeps its state.
 */
export const later = <Props extends Opens>(
	from: Part<ComponentType<Props>>
) => {
	function Later(props: Props) {
		const { onOpenChange, open } = props;
		const [Loaded, setLoaded] = useState<ComponentType<Props> | null>(null);
		const [ready, setReady] = useState(false);

		useEffect(() => {
			if (!open || Loaded) {
				return;
			}
			let live = true;
			from.load().then(
				(component) => {
					if (live) {
						setLoaded(() => component);
					}
				},
				() => {
					// Closed again, so the next click tries again.
					if (live) {
						onOpenChange(false);
						toast.error(
							"That did not load. Check your connection and try again."
						);
					}
				}
			);
			return () => {
				live = false;
			};
		}, [Loaded, onOpenChange, open]);

		useEffect(() => {
			setReady(Loaded !== null);
		}, [Loaded]);

		return Loaded ? <Loaded {...props} open={open && ready} /> : null;
	}
	return Later;
};
