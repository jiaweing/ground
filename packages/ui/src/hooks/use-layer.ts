"use client";

import { addLayer } from "@ground/ui/lib/back";
import { useEffect, useRef } from "react";

/** While `open`, Back in the Android app calls `close` (lib/back.ts). */
export function useLayer(open: boolean, close: () => void) {
	const closeRef = useRef(close);
	closeRef.current = close;
	useEffect(
		() => (open ? addLayer(() => closeRef.current()) : undefined),
		[open]
	);
}
