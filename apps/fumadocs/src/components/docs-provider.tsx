"use client";

import type { DefaultSearchDialogProps } from "fumadocs-ui/components/dialog/search-default";
import { RootProvider } from "fumadocs-ui/provider/next";
import {
	type ComponentProps,
	lazy,
	type ReactNode,
	Suspense,
	useEffect,
	useRef,
	useState,
} from "react";

const TRIGGER = "[data-search], [data-search-full]";
/** How long after the page has loaded the search loads on its own. */
const SETTLED_MS = 3000;

const FullSearchDialog = lazy(
	() => import("fumadocs-ui/components/dialog/search-default")
);

/** Tells the parent that the dialog next to it is on the page. */
function Ready({ onReady }: { onReady: () => void }) {
	useEffect(onReady, [onReady]);
	return null;
}

/**
 * The search dialog, loaded after the page instead of with it: its search
 * engine is about a sixth of the site's scripts. It loads when someone reaches
 * for search, or a few seconds after the page is done, so it is there by the
 * time most people press it. A press before that opens it once it has loaded.
 */
function SearchDialog(props: DefaultSearchDialogProps) {
	const { onOpenChange, open } = props;
	const [wanted, setWanted] = useState(false);
	const ready = useRef(false);
	const [markReady] = useState(() => () => {
		ready.current = true;
	});

	useEffect(() => {
		const load = () => setWanted(true);
		const reach = (event: Event) => {
			if (event.target instanceof Element && event.target.closest(TRIGGER)) {
				load();
				if (event.type === "click" && !ready.current) {
					onOpenChange(true);
				}
			}
		};
		let timer: ReturnType<typeof setTimeout> | undefined;
		const settle = () => {
			timer = setTimeout(load, SETTLED_MS);
		};
		if (document.readyState === "complete") {
			settle();
		} else {
			window.addEventListener("load", settle, { once: true });
		}
		const events = ["pointerover", "pointerdown", "focusin", "click"];
		for (const name of events) {
			document.addEventListener(name, reach);
		}
		return () => {
			clearTimeout(timer);
			window.removeEventListener("load", settle);
			for (const name of events) {
				document.removeEventListener(name, reach);
			}
		};
	}, [onOpenChange]);

	if (!(wanted || open)) {
		return null;
	}
	return (
		<Suspense fallback={null}>
			<FullSearchDialog {...props} />
			<Ready onReady={markReady} />
		</Suspense>
	);
}

/** The site is static files, so search loads a prebuilt index. */
const SEARCH: ComponentProps<typeof RootProvider>["search"] = {
	options: { type: "static" },
	SearchDialog,
};

export function DocsProvider({ children }: { children: ReactNode }) {
	return <RootProvider search={SEARCH}>{children}</RootProvider>;
}
