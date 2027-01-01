"use client";

import type { MouseEvent } from "react";

/** Keeps the focus, and with it the keyboard, where it is. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The grabber on top of a phone drawer: a tap switches between half and full
 * height. The first child of a panel that uses `usePhoneDrawer`, which answers
 * the tap and turns the handle off while the drawer is too short to grow.
 * Hidden from `md` up (docs/design/app-ui.md, Drawers and sheets).
 */
function DrawerHandle({ hidden }: { hidden?: boolean }) {
	return (
		<button
			aria-hidden={hidden}
			aria-label="Full height"
			data-phone-drawer="handle"
			onMouseDown={keepFocus}
			tabIndex={-1}
			type="button"
		/>
	);
}

export { DrawerHandle };
