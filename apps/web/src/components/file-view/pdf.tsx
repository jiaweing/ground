"use client";

import type { PDFDocumentLoadingTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { FileBar } from "@/components/file-view/file-bar";
import { loadPdfjs } from "@/components/file-view/pdfjs";
import { barRoom, type ViewerProps } from "@/components/file-view/viewer";
import { SecondaryButton } from "@/components/secondary-button";
import { openLink } from "@/lib/help";
import "./pdf.css";

/** Where scripts/pdf-assets.mjs puts the fonts and decoders. */
const asset = (folder: string) =>
	new URL(`/pdf/${folder}/`, window.location.href).href;

/** The width of the window, up to 125%. */
const FIT = "auto";
/** The rest of a PDF's links are places inside it, which PDF.js goes to. */
const OUTSIDE = /^(https?|mailto):/i;
/** How far the wheel turns for a zoom of e. */
const WHEEL = 300;

/** What the bar and the wheel use of PDF.js's page viewer. */
interface PdfPages {
	currentScaleValue: string;
	scrollPageIntoView: (target: { pageNumber: number }) => void;
	update: () => void;
	updateScale: (options: {
		origin?: number[];
		scaleFactor?: number;
		steps?: number;
	}) => void;
}

interface Password {
	send: (password: string) => void;
	wrong: boolean;
}

/** A PDF in PDF.js's own page viewer: only the pages in view are drawn. */
export function PdfView({ handle, name, onFail, onReady }: ViewerProps) {
	const container = useRef<HTMLDivElement>(null);
	const pagesRef = useRef<PdfPages | null>(null);
	const [page, setPage] = useState(1);
	const [pages, setPages] = useState(0);
	const [zoom, setZoom] = useState(1);
	const [password, setPassword] = useState<Password | null>(null);

	useEffect(() => {
		const element = container.current;
		if (!element) {
			return;
		}
		const stop = new AbortController();
		const { signal } = stop;
		let task: PDFDocumentLoadingTask | null = null;
		let port: Worker | null = null;

		const open = async () => {
			const [{ pdfjs, viewer }, data] = await Promise.all([
				loadPdfjs(),
				handle.getFile().then((file) => file.arrayBuffer()),
			]);
			if (signal.aborted) {
				return;
			}
			port = new Worker(new URL("./pdf-worker.ts", import.meta.url), {
				type: "module",
			});
			const eventBus = new viewer.EventBus();
			const linkService = new viewer.PDFLinkService({ eventBus });
			// PDF.js reads `abortSignal` to stop listening; its types leave it out.
			const ends = { abortSignal: signal };
			const shown = new viewer.PDFViewer({
				...ends,
				annotationMode: pdfjs.AnnotationMode.ENABLE,
				container: element,
				eventBus,
				linkService,
				viewer: element.firstElementChild as HTMLDivElement,
			});
			const goTo = shown.scrollPageIntoView.bind(shown);
			shown.scrollPageIntoView = (target) => {
				goTo(target);
				// A page or a place in it stops below the desktop title bar. A new zoom
				// comes through here as well, and keeps its place by itself.
				if (!target.allowNegativeOffset) {
					element.scrollTop -= barRoom(element);
				}
			};
			linkService.setViewer(shown);
			eventBus.on("pagesinit", () => {
				shown.currentScaleValue = FIT;
				// Fitting puts the first page at the very top, past the room above it.
				element.scrollTop = 0;
				pagesRef.current = shown;
				setPages(shown.pagesCount);
			});
			eventBus.on("pagerendered", onReady);
			eventBus.on("pagechanging", (event: { pageNumber: number }) =>
				setPage(event.pageNumber)
			);
			eventBus.on("scalechanging", (event: { scale: number }) =>
				setZoom(event.scale)
			);

			task = pdfjs.getDocument({
				cMapUrl: asset("cmaps"),
				data,
				iccUrl: asset("iccs"),
				standardFontDataUrl: asset("standard_fonts"),
				wasmUrl: asset("wasm"),
				worker: pdfjs.PDFWorker.create({ port }),
			});
			task.onPassword = (send: (password: string) => void, reason: number) => {
				onReady();
				setPassword({
					send,
					wrong: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD,
				});
			};
			const pdf = await task.promise;
			if (signal.aborted) {
				return;
			}
			setPassword(null);
			linkService.setDocument(pdf, null);
			shown.setDocument(pdf);
		};
		open().catch(() => {
			if (!signal.aborted) {
				onFail();
			}
		});

		// A page that fits keeps fitting when the window or the sidebar changes.
		const observer = new ResizeObserver(() => {
			const shown = pagesRef.current;
			if (shown?.currentScaleValue === FIT) {
				shown.currentScaleValue = FIT;
			}
			shown?.update();
		});
		observer.observe(element);

		element.addEventListener(
			"wheel",
			(event) => {
				if (event.ctrlKey || event.metaKey) {
					event.preventDefault();
					pagesRef.current?.updateScale({
						origin: [event.clientX, event.clientY],
						scaleFactor: Math.exp(-event.deltaY / WHEEL),
					});
				}
			},
			{ passive: false, signal }
		);
		element.addEventListener(
			"click",
			(event) => {
				const href = (event.target as Element)
					.closest("a[href]")
					?.getAttribute("href");
				if (href && OUTSIDE.test(href)) {
					event.preventDefault();
					event.stopPropagation();
					openLink(href);
				}
			},
			{ capture: true, signal }
		);

		return () => {
			stop.abort();
			observer.disconnect();
			pagesRef.current = null;
			const ended = task?.destroy() ?? Promise.resolve();
			ended.catch(() => undefined).finally(() => port?.terminate());
		};
	}, [handle, onFail, onReady]);

	return (
		<div className="relative min-h-0 flex-1 bg-muted dark:bg-background">
			<div
				className="absolute inset-0 overflow-auto"
				data-slot="file-scroll"
				ref={container}
			>
				<div className="pdfViewer pdf-pages" />
			</div>
			{password ? <PasswordForm name={name} password={password} /> : null}
			{pages > 0 ? (
				<FileBar
					onFit={() => {
						if (pagesRef.current) {
							pagesRef.current.currentScaleValue = FIT;
						}
					}}
					onPage={(next) => {
						pagesRef.current?.scrollPageIntoView({ pageNumber: next });
					}}
					onZoom={(steps) => pagesRef.current?.updateScale({ steps })}
					page={page}
					pages={pages}
					zoom={zoom}
				/>
			) : null}
		</div>
	);
}

function PasswordForm({
	name,
	password,
}: {
	name: string;
	password: Password;
}) {
	const [typed, setTyped] = useState("");
	const submit = (event?: FormEvent) => {
		event?.preventDefault();
		if (typed) {
			password.send(typed);
			setTyped("");
		}
	};
	return (
		<form
			className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background px-5 pb-16 text-center"
			onSubmit={submit}
		>
			<div className="flex max-w-full flex-col gap-1">
				<p className="break-words font-medium text-base">{name}</p>
				<p className="text-muted-foreground text-sm" role="status">
					{password.wrong
						? "That password is not right."
						: "This PDF has a password."}
				</p>
			</div>
			<div className="flex w-full max-w-xs items-center gap-2">
				<input
					aria-label="Password"
					autoComplete="off"
					autoFocus
					className="h-9 min-w-0 flex-1 rounded-full bg-muted px-4 text-base outline-none focus-visible:bg-accent md:text-sm"
					onChange={(event) => setTyped(event.target.value)}
					type="password"
					value={typed}
				/>
				<SecondaryButton disabled={!typed} onClick={() => submit()}>
					Open
				</SecondaryButton>
			</div>
		</form>
	);
}
