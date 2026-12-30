import { cn } from "@ground/ui/lib/utils";
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import type { SidebarStyle } from "@/lib/sidebar-style";

const SIDEBAR_WIDTH_KEY = "ground:sidebar-width";
const SIDEBAR_HIDDEN_KEY = "ground:sidebar-hidden";
const SIDEBAR_WIDTH = 248;
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 400;
/** The strip at the window's left edge that opens the peek card, in pixels. */
const PEEK_EDGE = 12;

const clampSidebar = (width: number): number =>
	Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));

/**
 * Sidebar width and hidden state, remembered on this device. Dragging the edge
 * moves a CSS variable while the pointer is down, so the editor does not render
 * on every pixel; the width is saved on release.
 */
export function useSidebarLayout() {
	const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_WIDTH);
	const [sidebarHidden, setSidebarHidden] = useState(false);
	const [peek, setPeek] = useState(false);
	const [resizing, setResizing] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
		if (saved > 0) {
			setSidebarWidth(clampSidebar(saved));
		}
		setSidebarHidden(localStorage.getItem(SIDEBAR_HIDDEN_KEY) === "1");
	}, []);

	const toggleSidebar = useCallback(() => {
		const hidden = localStorage.getItem(SIDEBAR_HIDDEN_KEY) !== "1";
		localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? "1" : "0");
		setSidebarHidden(hidden);
		setPeek(false);
	}, []);

	/**
	 * The peek card closes when the pointer leaves it, but not to the window edge:
	 * the card slides in over a pointer resting there and stops just beside it.
	 */
	const leavePeek = (event: ReactPointerEvent<HTMLElement>) => {
		if (event.clientX > PEEK_EDGE) {
			setPeek(false);
		}
	};

	const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) {
			return;
		}
		event.preventDefault();
		const handle = event.currentTarget;
		const startX = event.clientX;
		let width = sidebarWidth;
		handle.setPointerCapture(event.pointerId);
		setResizing(true);
		const onMove = (move: PointerEvent) => {
			width = clampSidebar(sidebarWidth + move.clientX - startX);
			rootRef.current?.style.setProperty("--sidebar-width", `${width}px`);
		};
		const onUp = () => {
			handle.removeEventListener("pointermove", onMove);
			handle.removeEventListener("pointerup", onUp);
			handle.removeEventListener("pointercancel", onUp);
			setResizing(false);
			setSidebarWidth(width);
			localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
		};
		handle.addEventListener("pointermove", onMove);
		handle.addEventListener("pointerup", onUp);
		handle.addEventListener("pointercancel", onUp);
	};

	// Ctrl \ (Cmd \ on a Mac) hides or shows the sidebar.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				(event.metaKey || event.ctrlKey) &&
				(event.key === "\\" || event.code === "Backslash")
			) {
				event.preventDefault();
				event.stopPropagation();
				toggleSidebar();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [toggleSidebar]);

	// The peek card closes when the pointer leaves it. A pointer that touched the
	// window edge and left without crossing the card closes it here.
	useEffect(() => {
		if (!peek || resizing) {
			return;
		}
		const close = () => setPeek(false);
		const onMove = (event: PointerEvent) => {
			if (event.clientX > sidebarWidth + 24) {
				close();
			}
		};
		const root = document.documentElement;
		root.addEventListener("pointerleave", close);
		window.addEventListener("pointermove", onMove);
		return () => {
			root.removeEventListener("pointerleave", close);
			window.removeEventListener("pointermove", onMove);
		};
	}, [peek, resizing, sidebarWidth]);

	return {
		leavePeek,
		peek,
		resizing,
		rootRef,
		setPeek,
		sidebarHidden,
		sidebarWidth,
		startResize,
		toggleSidebar,
	};
}

export type SidebarLayout = ReturnType<typeof useSidebarLayout>;

/** The card of Floating: the sidebar, its peek and the Ask AI panel. */
const FLOATING_CARD = "md:overflow-hidden md:rounded-2xl md:shadow-float";
/** The card of Inset: the page column and the Ask AI panel. */
const INSET_CARD =
	"md:my-2 md:mr-2 md:overflow-hidden md:rounded-2xl md:shadow-sm";

/** Classes of the desktop sidebar for its style, and whether it is hidden or peeking. */
export const asideClass = (
	style: SidebarStyle,
	hidden: boolean,
	peek: boolean
): string =>
	cn(
		"relative hidden w-[var(--sidebar-width)] shrink-0 flex-col text-sidebar-foreground md:flex",
		// Standard shares the page's surface; a card (Floating, peek) and the
		// Inset window take the sidebar fill.
		style === "standard" && !hidden ? "bg-background" : "bg-sidebar",
		(style === "floating" || hidden) && FLOATING_CARD,
		style === "floating" && !hidden && "md:my-2 md:ml-2",
		// Hidden: the sidebar leaves the layout and slides in over the page
		// while the pointer is at the left edge.
		hidden &&
			"md:fixed md:inset-y-2 md:left-2 md:z-40 md:transition-[translate,visibility] md:duration-150 md:ease-out",
		hidden && !peek && "md:invisible md:-translate-x-[calc(100%+1rem)]"
	);

/** Classes of the page column; Inset makes it a card. */
export const pageColumnClass = (style: SidebarStyle, hidden: boolean): string =>
	cn(
		"flex min-w-0 flex-1 flex-col bg-background",
		style === "inset" && INSET_CARD,
		style === "inset" && hidden && "md:ml-2"
	);

/**
 * Classes of the Ask AI panel on the right: on the page's surface, a second
 * page card in Inset, and the sidebar's card on the other side in Floating.
 */
export const askPanelClass = (style: SidebarStyle): string =>
	cn(
		"flex w-[400px] shrink-0 flex-col",
		style === "floating" ? "bg-sidebar" : "bg-background",
		style === "inset" && INSET_CARD,
		style === "floating" && FLOATING_CARD,
		style === "floating" && "md:my-2 md:mr-2"
	);
