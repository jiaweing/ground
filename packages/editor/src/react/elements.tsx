"use client";

import { fileKindOf } from "@ground/core/files/kinds";
import { Checkbox } from "@ground/ui/components/checkbox";
import { VideoPlayer } from "@ground/ui/components/video-player";
import { cn } from "@ground/ui/lib/utils";
import { isOrderedList } from "@platejs/list";
import {
	useTodoListElement,
	useTodoListElementState,
} from "@platejs/list/react";
import { TogglePlugin, useToggleButtonState } from "@platejs/toggle/react";
import { ChevronRightIcon, FileTextIcon, PaperclipIcon } from "lucide-react";
import type { TElement } from "platejs";
import {
	PlateElement,
	type PlateElementProps,
	PlateLeaf,
	type PlateLeafProps,
	type RenderNodeWrapper,
	useReadOnly,
} from "platejs/react";
import {
	createContext,
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	use,
	useEffect,
	useLayoutEffect,
	useState,
} from "react";
import { captionOf } from "../lib/page-images";
import { FileIcon } from "./file-icon";

/**
 * Block and inline components for the Ground editor, sized to
 * docs/design/app-ui.md (Editor blocks).
 */

/** Turns a file's link (relative to the page) into a URL the page can load. */
export type ResolveFile = (url: string) => Promise<string | null>;

export interface EditorLinks {
	/** Shows a picture of the page over the whole window. */
	openImage?: (element: TElement) => void;
	/** Opens a page from a mention or a subpage block: by its link when it has one, else by title. */
	openPage?: (title: string, url?: string) => void;
	/** Follows a link: to a page, a file in the workspace or a web address. */
	openUrl?: (url: string) => void;
	resolveFile?: ResolveFile;
}

export const EditorLinksContext = createContext<EditorLinks>({});

const stringOf = (element: TElement, key: string): string | undefined => {
	const value = element[key];
	return typeof value === "string" ? value : undefined;
};

/** 3 px inside each block and 2 px between blocks. */
const BLOCK = "mx-0 mt-0 mb-0.5 px-0 py-[3px]";

/** Links the page can load as they are; other links are files in the workspace. */
const LOADABLE_URL = /^(https?:|data:|blob:)/;

const textBlock = (
	as: "blockquote" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p",
	className: string
) =>
	function TextBlock(props: PlateElementProps) {
		return <PlateElement {...props} as={as} className={className} />;
	};

export const ParagraphElement = textBlock("p", BLOCK);
export const H1Element = textBlock(
	"h1",
	"mt-8 mb-1 font-medium text-[26px] leading-[1.3] md:text-[30px]"
);
export const H2Element = textBlock(
	"h2",
	"mt-6 mb-1 font-medium text-[22px] leading-[1.3] md:text-2xl"
);
export const H3Element = textBlock(
	"h3",
	"mt-4 mb-1 font-medium text-xl leading-[1.35]"
);
export const H4Element = textBlock(
	"h4",
	"mt-3 mb-1 font-medium text-lg leading-[1.4]"
);
export const H5Element = textBlock("h5", "mt-3 mb-1 font-medium text-base");
export const H6Element = textBlock(
	"h6",
	"mt-3 mb-1 font-medium text-muted-foreground text-base"
);
export const BlockquoteElement = textBlock(
	"blockquote",
	"my-1 border-foreground border-l-[3px] py-[3px] pl-3.5 text-lg"
);

export function HrElement(props: PlateElementProps) {
	return (
		<PlateElement {...props} className="py-2">
			<div contentEditable={false}>
				<hr className="m-0 border-border border-t" />
			</div>
			{props.children}
		</PlateElement>
	);
}

export function CodeBlockElement(props: PlateElementProps) {
	return (
		<PlateElement
			{...props}
			className="my-1 overflow-x-auto rounded-2xl bg-muted p-4 font-mono text-sm leading-[1.55]"
		>
			<pre className="m-0 font-mono">
				<code>{props.children}</code>
			</pre>
		</PlateElement>
	);
}

export function CodeLineElement(props: PlateElementProps) {
	return <PlateElement {...props} />;
}

export function CalloutElement(props: PlateElementProps) {
	const icon = stringOf(props.element, "icon");
	return (
		<PlateElement
			{...props}
			className="my-1 flex gap-3 rounded-2xl bg-muted p-4"
		>
			{icon ? (
				<span
					className="select-none text-xl leading-[1.6]"
					contentEditable={false}
				>
					{icon}
				</span>
			) : null}
			<div className="min-w-0 flex-1">{props.children}</div>
		</PlateElement>
	);
}

/**
 * A toggle's open state belongs to the page: `expanded` is written as
 * `> [!note]+` (docs/format.md), so a toggle opened before leaving the page is
 * open again on return or reload. Plate's `openIds` follows `expanded`.
 */
export function ToggleElement(props: PlateElementProps) {
	const { editor, element } = props;
	const id = element.id as string;
	const expanded = element.expanded === true;
	const { open } = useToggleButtonState(id);
	useLayoutEffect(() => {
		const openIds = editor.getOption(TogglePlugin, "openIds");
		if (openIds?.has(id) !== expanded) {
			editor.getApi(TogglePlugin).toggle.toggleIds([id], expanded);
		}
	}, [editor, expanded, id]);
	const buttonProps = {
		onClick: (event: MouseEvent) => {
			event.preventDefault();
			const path = editor.api.findPath(element);
			if (!path) {
				return;
			}
			// Folding is not an edit to undo, but it is saved with the page.
			editor.tf.withoutSaving(() => {
				if (open) {
					editor.tf.unsetNodes("expanded", { at: path });
				} else {
					editor.tf.setNodes({ expanded: true }, { at: path });
				}
			});
		},
		onMouseDown: (event: MouseEvent) => event.preventDefault(),
	};
	return (
		<PlateElement {...props} className={cn(BLOCK, "relative pl-6")}>
			<button
				aria-label={open ? "Collapse" : "Expand"}
				className="absolute top-[5px] left-0 flex size-5 items-center justify-center rounded-full text-muted-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1.5 pointer-coarse:after:-right-1 pointer-coarse:after:-left-5 hover:bg-accent"
				contentEditable={false}
				type="button"
				{...buttonProps}
			>
				<ChevronRightIcon
					className={cn(
						"size-4 transition-transform duration-100",
						open && "rotate-90"
					)}
				/>
			</button>
			{props.children}
		</PlateElement>
	);
}

export function LinkElement(props: PlateElementProps) {
	const url = stringOf(props.element, "url");
	const { openUrl } = use(EditorLinksContext);
	// A click opens the link; a drag over it selects its text.
	const onClick = (event: MouseEvent) => {
		event.preventDefault();
		if (url && openUrl && window.getSelection()?.isCollapsed !== false) {
			openUrl(url);
		}
	};
	return (
		<PlateElement
			{...props}
			as="a"
			attributes={{ ...props.attributes, href: url, onClick }}
			className="text-foreground underline decoration-muted-foreground/40 underline-offset-2 hover:decoration-foreground"
		/>
	);
}

export function TableElement(props: PlateElementProps) {
	return (
		<PlateElement {...props} className="my-2 overflow-x-auto rounded-2xl">
			<table className="w-full border-collapse text-[15px]">
				<tbody>{props.children}</tbody>
			</table>
		</PlateElement>
	);
}

export function TableRowElement(props: PlateElementProps) {
	return <PlateElement {...props} as="tr" className="odd:bg-muted/50" />;
}

export function TableCellElement(props: PlateElementProps) {
	return (
		<PlateElement
			{...props}
			as="td"
			className="min-w-24 px-3 py-1.5 align-top"
		/>
	);
}

export function TableHeaderCellElement(props: PlateElementProps) {
	return (
		<PlateElement
			{...props}
			as="th"
			className="min-w-24 bg-muted px-3 py-1.5 text-left align-top font-medium"
		/>
	);
}

/** Resolves a local file link through the workspace; external links load as they are. */
export const useFileUrl = (url: string | undefined): string | null => {
	const { resolveFile } = use(EditorLinksContext);
	const [resolved, setResolved] = useState<{
		src: string | null;
		url: string;
	} | null>(null);
	useEffect(() => {
		if (!url) {
			setResolved(null);
			return;
		}
		if (LOADABLE_URL.test(url) || !resolveFile) {
			setResolved({ src: url, url });
			return;
		}
		let live = true;
		resolveFile(url).then(
			(next) => {
				if (live) {
					setResolved({ src: next, url });
				}
			},
			() => {
				if (live) {
					setResolved(null);
				}
			}
		);
		return () => {
			live = false;
		};
	}, [url, resolveFile]);
	// Never the address of the link before this one.
	return resolved && resolved.url === url ? resolved.src : null;
};

export function ImageElement(props: PlateElementProps) {
	const url = stringOf(props.element, "url");
	const src = useFileUrl(url);
	const caption = captionOf(props.element);
	const { width } = props.element;
	const { openImage } = use(EditorLinksContext);
	const readOnly = useReadOnly();
	const onKeyDown = (event: KeyboardEvent) => {
		const erase = event.key === "Delete" || event.key === "Backspace";
		if (erase && !readOnly) {
			event.preventDefault();
			event.stopPropagation();
			const at = props.editor.api.findPath(props.element);
			if (at) {
				props.editor.tf.removeNodes({ at });
				props.editor.tf.focus();
			}
		} else if (event.key === "Enter" || event.key === " ") {
			// The button's own press, not a new line in the page.
			event.stopPropagation();
		}
	};
	return (
		<PlateElement {...props} className="py-2">
			<figure className="m-0" contentEditable={false}>
				{src ? (
					<button
						aria-label={caption ? `Enlarge ${caption}` : "Enlarge the image"}
						className="relative block max-w-full cursor-zoom-in rounded-xl outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:bg-foreground/15"
						onClick={() => openImage?.(props.element)}
						onKeyDown={onKeyDown}
						type="button"
					>
						{/* biome-ignore lint/performance/noImgElement: workspace files load from blob URLs */}
						{/* biome-ignore lint/correctness/useImageSize: the size comes from the file, or from the page's width */}
						<img
							alt={caption}
							className="max-w-full rounded-xl"
							draggable={false}
							src={src}
							style={typeof width === "number" ? { width } : undefined}
						/>
					</button>
				) : (
					<FileRow label={url ?? ""} />
				)}
				{caption ? (
					<figcaption className="pt-1 text-muted-foreground text-sm">
						{caption}
					</figcaption>
				) : null}
			</figure>
			{props.children}
		</PlateElement>
	);
}

/** A file in the page: opens in Ground when it can, else downloads. */
function FileRow({
	href,
	label,
	url,
}: {
	href?: string | null;
	label: string;
	url?: string;
}) {
	const { openUrl } = use(EditorLinksContext);
	const known = fileKindOf(url ?? label) !== null;
	const inner = (
		<>
			{known ? (
				<FileIcon path={url ?? label} />
			) : (
				<PaperclipIcon className="size-4 shrink-0 text-muted-foreground" />
			)}
			<span className="truncate">{label}</span>
		</>
	);
	const className =
		"flex items-center gap-2 rounded-2xl bg-muted px-3.5 py-2 text-sm";
	if (href && url && known && openUrl) {
		return (
			<button
				className={cn(
					className,
					"w-full text-left outline-none hover:bg-accent focus-visible:bg-accent"
				)}
				onClick={() => openUrl(url)}
				type="button"
			>
				{inner}
			</button>
		);
	}
	return href ? (
		<a className={className} download={label} href={href}>
			{inner}
		</a>
	) : (
		<div className={className}>{inner}</div>
	);
}

export function MediaFileElement(props: PlateElementProps) {
	const url = stringOf(props.element, "url");
	const href = useFileUrl(url);
	const label =
		stringOf(props.element, "name") ??
		(captionOf(props.element) || (url?.split("/").pop() ?? ""));
	const { type } = props.element;
	/** The address of a video the browser cannot play: that one is a file row. */
	const [broken, setBroken] = useState<string | null>(null);
	const asFile = type === "file" || !href || broken === href;
	return (
		<PlateElement {...props} className="py-1">
			<div contentEditable={false}>
				{type === "video" && !asFile ? (
					<VideoPlayer
						key={href}
						label={label}
						onFail={() => setBroken(href)}
						src={href}
					/>
				) : null}
				{type === "audio" && href ? (
					// biome-ignore lint/a11y/useMediaCaption: user files carry no caption track
					<audio className="w-full" controls src={href} />
				) : null}
				{asFile ? (
					<FileRow href={href} label={label} url={url} />
				) : null}
			</div>
			{props.children}
		</PlateElement>
	);
}

function PageChip({ title }: { title: string }) {
	const { openPage } = use(EditorLinksContext);
	return (
		<button
			className="inline-flex items-center gap-1 rounded-sm px-0.5 text-left underline decoration-muted-foreground/40 underline-offset-2 hover:bg-accent"
			onClick={() => openPage?.(title)}
			type="button"
		>
			<FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
			<span>{title}</span>
		</button>
	);
}

export function SubpageElement(props: PlateElementProps) {
	const title = stringOf(props.element, "value") ?? "";
	return (
		<PlateElement {...props} className={BLOCK}>
			<div contentEditable={false}>
				<PageChip title={title} />
			</div>
			{props.children}
		</PlateElement>
	);
}

export function MentionElement(props: PlateElementProps) {
	const title = stringOf(props.element, "value") ?? "";
	const alias = stringOf(props.element, "alias");
	const url = stringOf(props.element, "url");
	const { openPage } = use(EditorLinksContext);
	return (
		<PlateElement {...props} as="span" className="inline">
			<button
				className="inline rounded-sm px-0.5 text-left underline decoration-muted-foreground/40 underline-offset-2 hover:bg-accent"
				contentEditable={false}
				onClick={() => openPage?.(title, url)}
				type="button"
			>
				{alias ?? title}
			</button>
			{props.children}
		</PlateElement>
	);
}

export function DateElement(props: PlateElementProps) {
	const date = stringOf(props.element, "date") ?? "";
	return (
		<PlateElement {...props} as="span" className="inline">
			<span
				className="rounded-sm bg-muted px-1 text-muted-foreground"
				contentEditable={false}
			>
				{date}
			</span>
			{props.children}
		</PlateElement>
	);
}

export function EquationElement(props: PlateElementProps) {
	const tex = stringOf(props.element, "texExpression") ?? "";
	return (
		<PlateElement {...props} className="py-1">
			<div
				className="overflow-x-auto rounded-2xl bg-muted px-4 py-3 font-mono text-sm"
				contentEditable={false}
			>
				{tex}
			</div>
			{props.children}
		</PlateElement>
	);
}

export function InlineEquationElement(props: PlateElementProps) {
	const tex = stringOf(props.element, "texExpression") ?? "";
	return (
		<PlateElement {...props} as="span" className="inline">
			<span className="font-mono text-[0.875em]" contentEditable={false}>
				{tex}
			</span>
			{props.children}
		</PlateElement>
	);
}

export function CodeLeaf(props: PlateLeafProps) {
	return (
		<PlateLeaf
			{...props}
			as="code"
			className="rounded-sm bg-muted px-1 font-mono text-[0.875em] text-page-red"
		/>
	);
}

export function HighlightLeaf(props: PlateLeafProps) {
	return (
		<PlateLeaf
			{...props}
			as="mark"
			className="rounded-sm bg-page-yellow-bg text-inherit"
		/>
	);
}

export function KbdLeaf(props: PlateLeafProps) {
	return (
		<PlateLeaf
			{...props}
			as="kbd"
			className="rounded-sm bg-muted px-1 font-sans text-[0.875em]"
		/>
	);
}

function TodoMarker(props: PlateElementProps) {
	const state = useTodoListElementState({ element: props.element });
	const { checkboxProps } = useTodoListElement(state);
	const readOnly = useReadOnly();
	return (
		<div contentEditable={false}>
			<Checkbox
				className="absolute top-[5px] -left-6 rounded-sm data-checked:bg-brand data-checked:text-brand-foreground"
				disabled={readOnly}
				{...checkboxProps}
			/>
		</div>
	);
}

function List(props: PlateElementProps & { children?: ReactNode }) {
	const { element } = props;
	const style = element.listStyleType as string;
	const start = element.listStart as number | undefined;
	const todo = style === "todo";
	const Tag = isOrderedList(element) ? "ol" : "ul";
	return (
		<Tag
			className="relative m-0 p-0"
			start={start}
			style={{ listStyleType: todo ? "none" : style }}
		>
			{todo ? <TodoMarker {...props} /> : null}
			<li
				className={cn(
					todo &&
						element.checked === true &&
						"text-muted-foreground line-through"
				)}
			>
				{props.children}
			</li>
		</Tag>
	);
}

/** Wraps any block with `listStyleType` in a list item (Plate's indent list). */
export const BlockList: RenderNodeWrapper = (props) => {
	if (!props.element.listStyleType) {
		return;
	}
	return (inner) => <List {...inner} />;
};
