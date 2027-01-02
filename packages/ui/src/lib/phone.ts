/**
 * Below this width every popover, menu, dialog and sheet opens as a bottom
 * drawer (docs/design/app-ui.md, Drawers and sheets). Tailwind's `md`, so the
 * `max-md:` and `md:` classes split at the same place.
 */
export const PHONE_QUERY = "(max-width: 767px)";

/** Whether the window is phone width right now. */
export const isPhone = (): boolean =>
	typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;
