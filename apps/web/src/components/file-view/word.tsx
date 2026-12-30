"use client";

import { zoomStep } from "@ground/ui/lib/zoom";
import { renderAsync } from "docx-preview";
import { useEffect, useRef, useState } from "react";
import { FileBar } from "@/components/file-view/file-bar";
import type { ViewerProps } from "@/components/file-view/viewer";
import { openLink } from "@/lib/help";

/**
 * The document draws in a frame of its own, so its styles stay out of the app.
 * The policy stops everything in it from running or reaching the network.
 */
const FRAME = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data: blob:; font-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"></head><body></body></html>`;

/** Over docx-preview's grey room around the pages: the app's own shows instead. */
const FRAME_STYLE = `
html { color-scheme: light; scroll-padding-top: var(--window-bar, 0px); }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-track { margin-top: var(--window-bar, 0px); }
::-webkit-scrollbar-thumb { background: transparent content-box; border: 3px solid transparent; border-radius: 9999px; }
:hover::-webkit-scrollbar-thumb { background-color: rgb(128 128 128 / 0.5); }
body { margin: 0; padding-top: var(--window-bar, 0px); font-family: Arial, Helvetica, sans-serif; -webkit-text-size-adjust: none; text-size-adjust: none; }
.docx-wrapper { box-sizing: border-box; width: max-content !important; min-width: 100%; padding: 20px 20px 80px !important; background: none !important; }
.docx-wrapper > section.docx { margin: 0 0 16px !important; box-shadow: 0 1px 3px rgb(0 0 0 / 0.12) !important; }
`;

/** The room left and right of a page. */
const MARGIN = 40;
const SERIF =
	/times|georgia|garamond|cambria|palatino|baskerville|bodoni|century|bookman|minion|song|ming/i;
const HAS_FALLBACK = /serif\s*$/i;

/** A font missing on this computer falls back to one of its kind, not to Times. */
const addFallback = (style: CSSStyleDeclaration | undefined) => {
	const family = style?.fontFamily;
	if (style && family && !HAS_FALLBACK.test(family)) {
		style.fontFamily = `${family}, ${SERIF.test(family) ? "serif" : "sans-serif"}`;
	}
};

/** Draws the document in the frame and gives the width of its widest page. */
const draw = async (inner: Document, file: File): Promise<number> => {
	const styles = inner.createElement("div");
	inner.head.append(styles);
	await renderAsync(file, inner.body, styles, {
		experimental: true,
		renderAltChunks: false,
		useBase64URL: true,
	});
	// The room under the desktop title bar; the frame does not inherit it.
	inner.documentElement.style.setProperty(
		"--window-bar",
		getComputedStyle(document.documentElement).getPropertyValue("--window-bar")
	);
	const own = inner.createElement("style");
	own.textContent = FRAME_STYLE;
	inner.head.append(own);
	for (const sheet of inner.styleSheets) {
		for (const rule of sheet.cssRules) {
			addFallback((rule as CSSStyleRule).style);
		}
	}
	for (const element of inner.querySelectorAll<HTMLElement>(
		"[style*='font-family']"
	)) {
		addFallback(element.style);
	}
	const pages = inner.querySelectorAll<HTMLElement>("section.docx");
	return Math.max(1, ...Array.from(pages, (page) => page.offsetWidth));
};

/** Links open as they do in a page, and the app's shortcuts keep working. */
const listen = (inner: Document) => {
	inner.addEventListener("click", (event) => {
		const href = (event.target as Element)
			.closest?.("a[href]")
			?.getAttribute("href");
		if (!href) {
			return;
		}
		event.preventDefault();
		if (href.startsWith("#")) {
			inner.getElementById(href.slice(1))?.scrollIntoView();
		} else {
			openLink(href);
		}
	});
	inner.addEventListener("keydown", (event) => {
		if (!window.dispatchEvent(new KeyboardEvent("keydown", event))) {
			event.preventDefault();
		}
	});
};

/** A Word document, drawn page by page from its own styles. */
export function WordView({ handle, name, onFail, onReady }: ViewerProps) {
	const frame = useRef<HTMLIFrameElement>(null);
	/** The widest page, in pixels at 100%. */
	const [width, setWidth] = useState(0);
	const [room, setRoom] = useState(0);
	/** Null while the page fits the window. */
	const [zoom, setZoom] = useState<number | null>(null);
	const fit = width && room ? Math.min(1, (room - MARGIN) / width) : 1;
	const scale = zoom ?? fit;

	useEffect(() => {
		const element = frame.current;
		if (!element) {
			return;
		}
		const observer = new ResizeObserver(() => setRoom(element.clientWidth));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		const wrapper =
			frame.current?.contentDocument?.querySelector<HTMLElement>(
				".docx-wrapper"
			);
		if (wrapper && width) {
			wrapper.style.zoom = String(scale);
		}
	}, [scale, width]);

	const open = async () => {
		const inner = frame.current?.contentDocument;
		if (inner) {
			const widest = await draw(inner, await handle.getFile());
			listen(inner);
			setWidth(widest);
			onReady();
		}
	};

	return (
		<div className="relative flex min-h-0 flex-1 bg-muted dark:bg-background">
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad is the frame being ready, not a person */}
			<iframe
				className="min-h-0 w-full flex-1"
				data-slot="file-scroll"
				onLoad={() => {
					open().catch(onFail);
				}}
				ref={frame}
				// Safari runs no listener in a frame without allow-scripts; the
				// policy above is what keeps scripts out.
				sandbox="allow-same-origin allow-scripts"
				srcDoc={FRAME}
				// The same scheme as the document inside, or the browser paints the
				// room around the pages white in dark mode.
				style={{
					colorScheme: "light",
					visibility: width ? undefined : "hidden",
				}}
				title={name}
			/>
			{width ? (
				<FileBar
					onFit={() => setZoom(null)}
					onZoom={(direction) => setZoom(zoomStep(scale, direction))}
					zoom={scale}
				/>
			) : null}
		</div>
	);
}
