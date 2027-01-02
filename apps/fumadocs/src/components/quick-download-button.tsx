"use client";

import type { DownloadButton as MovingButton } from "@ground/ui/components/download-button";
import { DownloadButtonStill } from "@ground/ui/components/download-button-still";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/** How long after the page has loaded the moving button loads on its own. */
const SETTLED_MS = 3000;

interface Props {
	"aria-label": string;
	href: string | (() => Promise<string>);
	variant?: "primary" | "secondary";
}

/** What the still button was given before it was replaced. */
interface Before {
	focused: boolean;
	pressed: boolean;
}

/**
 * The download button, without waiting for what animates it: a still button
 * that looks the same stands in until the real one has loaded, which starts
 * when someone reaches for it or a few seconds after the page is done. A press
 * before that is passed on.
 */
export function DownloadButton(props: Props) {
	const { "aria-label": label, variant } = props;
	const [Moving, setMoving] = useState<typeof MovingButton | null>(null);
	const place = useRef<HTMLSpanElement>(null);
	const before = useRef<Before>({ focused: false, pressed: false });

	const load = useCallback(() => {
		import("@ground/ui/components/download-button").then(
			(file) => {
				const { activeElement } = document;
				before.current.focused =
					place.current?.contains(activeElement) ?? false;
				setMoving(() => file.DownloadButton);
			},
			() => {
				// Offline for a moment: the next press tries again.
				before.current.pressed = false;
			}
		);
	}, []);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const settle = () => {
			timer = setTimeout(load, SETTLED_MS);
		};
		if (document.readyState === "complete") {
			settle();
		} else {
			window.addEventListener("load", settle, { once: true });
		}
		return () => {
			clearTimeout(timer);
			window.removeEventListener("load", settle);
		};
	}, [load]);

	useLayoutEffect(() => {
		const button = Moving && place.current?.querySelector("button");
		if (!button) {
			return;
		}
		const { focused, pressed } = before.current;
		before.current = { focused: false, pressed: false };
		if (focused) {
			button.focus({ preventScroll: true });
		}
		if (pressed) {
			button.click();
		}
	}, [Moving]);

	return (
		<span className="contents" ref={place}>
			{Moving ? (
				<Moving {...props} />
			) : (
				<DownloadButtonStill
					aria-label={label}
					onClick={() => {
						before.current.pressed = true;
						load();
					}}
					onFocus={load}
					onPointerEnter={load}
					variant={variant}
				/>
			)}
		</span>
	);
}
