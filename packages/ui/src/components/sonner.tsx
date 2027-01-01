"use client";

import {
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	OctagonXIcon,
	TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const PHONE_QUERY = "(max-width: 767px)";
/** Space between a toast and the top edge of the drawer under it. */
const DRAWER_GAP_PX = 12;
/** Room a toast keeps at the top of the screen over a drawer pulled up. */
const TOAST_ROOM_PX = 96;
/** A drawer slides for a few hundred ms; measure once more after it settles. */
const SETTLE_MS = 320;

/**
 * How far up to lift the toasts so they sit above the top edge of the highest
 * open phone drawer (a `data-phone-drawer` panel), so a toast never covers a
 * drawer's actions. Null when no drawer is open or the screen is not a phone.
 */
function useDrawerLift(): number | null {
	const [lift, setLift] = useState<number | null>(null);
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const measure = () => {
			let top = Number.POSITIVE_INFINITY;
			if (window.matchMedia(PHONE_QUERY).matches) {
				for (const panel of document.querySelectorAll(
					'[data-phone-drawer~="panel"]'
				)) {
					const rect = panel.getBoundingClientRect();
					if (rect.height > 0) {
						top = Math.min(top, rect.top);
					}
				}
			}
			setLift(
				Number.isFinite(top)
					? Math.max(
							0,
							Math.round(window.innerHeight - Math.max(top, TOAST_ROOM_PX))
						) + DRAWER_GAP_PX
					: null
			);
		};
		const schedule = () => {
			measure();
			clearTimeout(timer);
			timer = setTimeout(measure, SETTLE_MS);
		};
		const observer = new MutationObserver(schedule);
		observer.observe(document.body, {
			attributes: true,
			childList: true,
			subtree: true,
		});
		window.addEventListener("resize", schedule);
		document.addEventListener("transitionend", measure, true);
		schedule();
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", schedule);
			document.removeEventListener("transitionend", measure, true);
			clearTimeout(timer);
		};
	}, []);
	return lift;
}

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();
	const lift = useDrawerLift();

	return (
		<Sonner
			className="toaster group"
			icons={{
				error: <OctagonXIcon className="size-4" />,
				info: <InfoIcon className="size-4" />,
				loading: <Loader2Icon className="size-4 animate-spin" />,
				success: <CircleCheckIcon className="size-4" />,
				warning: <TriangleAlertIcon className="size-4" />,
			}}
			style={
				{
					"--border-radius": "var(--radius-3xl)",
					"--normal-bg": "var(--popover)",
					"--normal-border": "transparent",
					"--normal-text": "var(--popover-foreground)",
				} as React.CSSProperties
			}
			theme={theme as ToasterProps["theme"]}
			toastOptions={{
				classNames: {
					actionButton:
						"h-7! rounded-full! px-3! pointer-coarse:h-10! pointer-coarse:px-4!",
					cancelButton:
						"h-7! rounded-full! px-3! pointer-coarse:h-10! pointer-coarse:px-4!",
					toast: "cn-toast px-5! font-sans",
				},
			}}
			{...(lift === null
				? {}
				: { mobileOffset: { bottom: lift }, offset: { bottom: lift } })}
			{...props}
		/>
	);
};

export { Toaster };
