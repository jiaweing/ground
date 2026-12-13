"use client";

import { Fragment, type ReactNode } from "react";

/**
 * An AI answer as text: the Markdown a chat model writes (paragraphs, headings,
 * lists, code, bold, inline code) at 14 px, with `[n]` citations as chips.
 */

interface Item {
	id: number;
	text: string;
}

type Block =
	| { id: number; kind: "code"; text: string }
	| { id: number; kind: "heading"; text: string }
	| { id: number; items: Item[]; kind: "list"; ordered: boolean }
	| { id: number; kind: "paragraph"; text: string };

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\])/g;
const CITE = /^\[(\d{1,2})\]$/;

/** Reads Markdown line by line into blocks; each block and list item keeps its first line number as id. */
class BlockReader {
	readonly blocks: Block[] = [];
	private paragraph: string[] = [];
	private paragraphStart = 0;

	flush() {
		if (this.paragraph.length > 0) {
			this.blocks.push({
				id: this.paragraphStart,
				kind: "paragraph",
				text: this.paragraph.join(" "),
			});
			this.paragraph = [];
		}
	}

	/** A fenced code block starting at `start`; returns the line after it. */
	code(lines: readonly string[], start: number): number {
		this.flush();
		let index = start + 1;
		const code: string[] = [];
		while (index < lines.length && !FENCE.test(lines[index] ?? "")) {
			code.push(lines[index] ?? "");
			index += 1;
		}
		this.blocks.push({ id: start, kind: "code", text: code.join("\n") });
		return index + 1;
	}

	item(id: number, text: string, ordered: boolean) {
		this.flush();
		const previous = this.blocks.at(-1);
		if (previous?.kind === "list" && previous.ordered === ordered) {
			previous.items.push({ id, text });
		} else {
			this.blocks.push({ id, items: [{ id, text }], kind: "list", ordered });
		}
	}

	line(id: number, line: string) {
		const heading = HEADING.exec(line);
		const bullet = BULLET.exec(line);
		const numbered = NUMBERED.exec(line);
		if (heading) {
			this.flush();
			this.blocks.push({ id, kind: "heading", text: heading[1] ?? "" });
		} else if (bullet) {
			this.item(id, bullet[1] ?? "", false);
		} else if (numbered) {
			this.item(id, numbered[1] ?? "", true);
		} else if (line.trim()) {
			if (this.paragraph.length === 0) {
				this.paragraphStart = id;
			}
			this.paragraph.push(line.trim());
		} else {
			this.flush();
		}
	}
}

const blocksOf = (markdown: string): Block[] => {
	const reader = new BlockReader();
	const lines = markdown.split("\n");
	let index = 0;
	while (index < lines.length) {
		const line = lines[index] ?? "";
		if (FENCE.test(line)) {
			index = reader.code(lines, index);
		} else {
			reader.line(index, line);
			index += 1;
		}
	}
	reader.flush();
	return reader.blocks;
};

function Inline({
	onCite,
	sourceCount,
	text,
}: {
	onCite: (n: number) => void;
	sourceCount: number;
	text: string;
}) {
	const parts = text.split(INLINE);
	return (
		<>
			{parts.map((part, index) => {
				const key = `${index}-${part.length}`;
				const cite = CITE.exec(part);
				if (cite) {
					const n = Number(cite[1]);
					if (n >= 1 && n <= sourceCount) {
						return <CiteChip key={key} n={n} onClick={() => onCite(n)} />;
					}
					return <Fragment key={key}>{part}</Fragment>;
				}
				if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
					return (
						<strong className="font-medium" key={key}>
							{part.slice(2, -2)}
						</strong>
					);
				}
				if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
					return (
						<code
							className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[13px]"
							key={key}
						>
							{part.slice(1, -1)}
						</code>
					);
				}
				return <Fragment key={key}>{part}</Fragment>;
			})}
		</>
	);
}

/** The numbered source chip: 16 px tall, `--muted` fill. */
export const CITE_CHIP =
	"mx-0.5 inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-sm bg-muted px-1 align-[1px] text-[11px] text-muted-foreground tabular-nums leading-none";

export function CiteChip({ n, onClick }: { n: number; onClick: () => void }) {
	return (
		<button
			aria-label={`Source ${n}`}
			className={`${CITE_CHIP} hover:bg-accent hover:text-foreground`}
			onClick={onClick}
			type="button"
		>
			{n}
		</button>
	);
}

export function AnswerText({
	markdown,
	onCite,
	sourceCount,
}: {
	markdown: string;
	onCite: (n: number) => void;
	sourceCount: number;
}) {
	const inline = (text: string) => (
		<Inline onCite={onCite} sourceCount={sourceCount} text={text} />
	);
	const out: ReactNode[] = blocksOf(markdown).map((block) => {
		const key = block.id;
		switch (block.kind) {
			case "code":
				return (
					<pre
						className="m-0 overflow-x-auto rounded-2xl bg-muted p-3 font-mono text-[13px] leading-5"
						key={key}
					>
						{block.text}
					</pre>
				);
			case "heading":
				return (
					<p className="m-0 font-medium" key={key}>
						{inline(block.text)}
					</p>
				);
			case "list": {
				const List = block.ordered ? "ol" : "ul";
				return (
					<List
						className={
							block.ordered
								? "m-0 list-decimal pl-5"
								: "m-0 list-disc pl-5 marker:text-muted-foreground"
						}
						key={key}
					>
						{block.items.map((item) => (
							<li key={item.id}>{inline(item.text)}</li>
						))}
					</List>
				);
			}
			default:
				return (
					<p className="m-0" key={key}>
						{inline(block.text)}
					</p>
				);
		}
	});
	return (
		<div className="flex flex-col gap-2 text-sm leading-[22px]">{out}</div>
	);
}
