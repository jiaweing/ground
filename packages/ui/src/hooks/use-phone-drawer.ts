"use client";

import { addLayer } from "@ground/ui/lib/back";
import { isPhone, PHONE_QUERY } from "@ground/ui/lib/phone";
import {
	type Ref,
	type RefCallback,
	useCallback,
	useRef,
	useSyncExternalStore,
} from "react";

const subscribe = (change: () => void) => {
	const list = window.matchMedia(PHONE_QUERY);
	list.addEventListener("change", change);
	return () => list.removeEventListener("change", change);
};

/** Whether the window is phone width, following changes. */
export const usePhone = (): boolean =>
	useSyncExternalStore(subscribe, isPhone, () => false);

/** Sets a ref of any kind. */
const assign = <T>(ref: Ref<T> | undefined, value: T | null) => {
	if (typeof ref === "function") {
		ref(value);
	} else if (ref) {
		ref.current = value;
	}
};

/**
 * Makes a panel with `data-phone-drawer` behave as a bottom drawer on phones.
 * It opens at its own height, half the screen at most. One with more to show
 * follows a finger up to nearly full height, and every drawer follows it down:
 * to half, then closed through `close`. Its content scrolls at full height, or
 * when the finger starts on a list already scrolled. A tap on the handle
 * switches heights and typing takes the full one. While it is shown the
 * keyboard's height is kept in `--keyboard-inset`, so the drawer sits above it.
 * At every width Back in the Android app closes it (lib/back.ts).
 * Returns the ref for the panel, joined with `ref` when the caller passes one.
 */
export function usePhoneDrawer<T extends HTMLElement>(
	close: () => void,
	ref?: Ref<T>
): RefCallback<T> {
	const closeRef = useRef(close);
	closeRef.current = close;
	const detach = useRef<(() => void) | null>(null);

	return useCallback(
		(panel: T | null) => {
			assign(ref, panel);
			detach.current?.();
			detach.current = null;
			if (!panel) {
				return;
			}
			let live = true;
			let letGo: (() => void) | undefined;
			const removeLayer = addLayer(
				() => closeRef.current(),
				() => panel.hasAttribute("data-closed")
			);
			detach.current = () => {
				live = false;
				removeLayer();
				letGo?.();
			};
			import("@ground/ui/lib/phone-drawer")
				.then(({ attachPhoneDrawer }) => {
					if (live) {
						letGo = attachPhoneDrawer(panel, () => closeRef.current());
					}
				})
				// Without it the drawer stays at half, and the next one tries again.
				.catch(() => undefined);
		},
		[ref]
	);
}
