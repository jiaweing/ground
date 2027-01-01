"use client";

import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { cn } from "@ground/ui/lib/utils";
import { FileTextIcon, FolderOpenIcon, XIcon } from "lucide-react";
import {
	type DragEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	entriesFrom,
	type Imported,
	importEntries,
	planNotion,
} from "@/lib/transfer";
import type { Workspace } from "@/lib/workspace";

type Step =
	| { kind: "source" }
	| { done: number; kind: "progress"; total: number }
	| { kind: "result"; result: Imported };

/** `1 page`, `12 pages`. */
export const count = (value: number, one: string) =>
	`${value.toLocaleString()} ${one}${value === 1 ? "" : "s"}`;

/**
 * Whether this device can pick a whole folder to import: desktop browsers
 * can, phones and tablets cannot. False until mounted. The import copy reads
 * this, so it never offers a folder where there is no way to choose one.
 */
export function useCanPickFolder(): boolean {
	const [canPickFolder, setCanPickFolder] = useState(false);
	useEffect(() => {
		setCanPickFolder(
			"webkitdirectory" in HTMLInputElement.prototype &&
				!window.matchMedia("(pointer: coarse)").matches
		);
	}, []);
	return canPickFolder;
}

/** The dialog's wording: a folder is named only where one can be picked. */
function importCopy(canPickFolder: boolean) {
	return canPickFolder
		? {
				description:
					"Bring Markdown files, a zip or a folder into the workspace",
				nothingFound:
					"No Markdown pages found. Choose .md files, a zip of them, or a folder.",
			}
		: {
				description: "Bring Markdown files or a zip into the workspace",
				nothingFound:
					"No Markdown pages found. Choose .md files or a zip of them.",
			};
}

/**
 * Import Markdown: `.md` files, a zip, or a whole folder, into the workspace.
 * Pages keep their nesting and land at the top level.
 */
export function ImportDialog({
	onImported,
	onOpenChange,
	open,
	workspace,
}: {
	/** After an import, with the page to open (or null to stay). */
	onImported: (open: string | null) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	workspace: Workspace;
}) {
	const [step, setStep] = useState<Step>({ kind: "source" });
	const [dragging, setDragging] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [showSkipped, setShowSkipped] = useState(false);
	const canPickFolder = useCanPickFolder();
	const copy = importCopy(canPickFolder);
	const filesInput = useRef<HTMLInputElement>(null);
	const folderInput = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (open) {
			setStep({ kind: "source" });
			setError(null);
			setShowSkipped(false);
		}
	}, [open]);

	// The folder input needs the non-standard attribute React does not type.
	useEffect(() => {
		folderInput.current?.setAttribute("webkitdirectory", "");
	});

	const run = async (files: Iterable<File>) => {
		setError(null);
		try {
			const picked = await entriesFrom(files);
			// A Notion export dropped here imports the same as from Import from Notion.
			const entries = (await planNotion(picked))?.entries ?? picked;
			if (!entries.some((entry) => entry.path.toLowerCase().endsWith(".md"))) {
				setError(copy.nothingFound);
				return;
			}
			setStep({ done: 0, kind: "progress", total: entries.length });
			const result = await importEntries(workspace, entries, (done, total) =>
				setStep({ done, kind: "progress", total })
			);
			setStep({ kind: "result", result });
			onImported(null);
		} catch (cause) {
			setStep({ kind: "source" });
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	};

	return (
		<Dialog
			className="md:w-[560px]"
			description={copy.description}
			onOpenChange={onOpenChange}
			open={open}
			title="Import Markdown"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">Import Markdown</h2>
				<DialogClose
					aria-label="Close import"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 pb-5">
				{step.kind === "source" ? (
					<>
						<SourceRow
							className={dragging ? "bg-brand/12" : undefined}
							icon={<FileTextIcon />}
							line="Drop .md files or a zip here, or choose files"
							onClick={() => filesInput.current?.click()}
							onDragLeave={() => setDragging(false)}
							onDragOver={(event) => {
								event.preventDefault();
								setDragging(true);
							}}
							onDrop={(event) => {
								event.preventDefault();
								setDragging(false);
								run(event.dataTransfer.files);
							}}
						>
							Markdown files or a zip
						</SourceRow>
						{canPickFolder ? (
							<SourceRow
								icon={<FolderOpenIcon />}
								line="Keeps its subfolders, images and files"
								onClick={() => folderInput.current?.click()}
							>
								A folder
							</SourceRow>
						) : null}
						<input
							accept=".md,.markdown,.zip"
							className="hidden"
							multiple
							onChange={(event) => {
								if (event.target.files?.length) {
									run(event.target.files);
								}
								event.target.value = "";
							}}
							ref={filesInput}
							type="file"
						/>
						<input
							className="hidden"
							onChange={(event) => {
								if (event.target.files?.length) {
									run(event.target.files);
								}
								event.target.value = "";
							}}
							ref={folderInput}
							type="file"
						/>
						<p className="m-0 text-[13px] text-muted-foreground">
							Pages land at the top of the workspace and keep their nesting. A
							name already in use gets a number.
						</p>
						{error ? (
							<p className="m-0 text-destructive text-sm" role="alert">
								{error}
							</p>
						) : null}
					</>
				) : null}
				{step.kind === "progress" ? (
					<div className="flex flex-col gap-3 py-4">
						<p className="m-0 font-medium text-sm">
							Importing {step.done.toLocaleString()} of{" "}
							{step.total.toLocaleString()}
						</p>
						<div className="h-0.5 w-full overflow-hidden rounded-full bg-muted">
							<div
								className="h-full bg-brand"
								style={{
									width: `${step.total ? (step.done / step.total) * 100 : 0}%`,
								}}
							/>
						</div>
					</div>
				) : null}
				{step.kind === "result" ? (
					<div className="flex flex-col gap-3 pt-1">
						<p className="m-0 font-medium text-sm">
							Imported {count(step.result.pages, "page")}
							{step.result.files > 0
								? ` and ${count(step.result.files, "file")}`
								: ""}
						</p>
						{step.result.skipped.length > 0 ? (
							<div className="flex flex-col gap-1">
								<button
									aria-expanded={showSkipped}
									className="self-start text-[13px] text-muted-foreground underline-offset-2 hover:underline"
									onClick={() => setShowSkipped((shown) => !shown)}
									type="button"
								>
									{count(step.result.skipped.length, "item")} skipped
								</button>
								{showSkipped ? (
									<ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0 text-[13px]">
										{step.result.skipped.map((item) => (
											<li className="flex flex-col" key={item.path}>
												<span className="truncate">{item.path}</span>
												<span className="text-muted-foreground">
													{item.reason}
												</span>
											</li>
										))}
									</ul>
								) : null}
							</div>
						) : null}
						<div className="flex justify-end" data-phone-drawer="footer">
							<button
								className="tap-h h-9 rounded-full bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
								onClick={() => {
									onOpenChange(false);
									onImported(step.result.first);
								}}
								type="button"
							>
								{step.result.first ? "Open imported pages" : "Done"}
							</button>
						</div>
					</div>
				) : null}
			</div>
		</Dialog>
	);
}

/** A 64 px source row of the import dialogs: icon, label and one muted line. */
export function SourceRow({
	children,
	className,
	icon,
	line,
	...events
}: {
	children: ReactNode;
	className?: string;
	icon: ReactNode;
	line: string;
	onClick: () => void;
	onDragLeave?: () => void;
	onDragOver?: (event: DragEvent) => void;
	onDrop?: (event: DragEvent) => void;
}) {
	return (
		<button
			className={cn(
				"flex h-16 w-full items-center gap-3 rounded-2xl bg-muted px-4 text-left hover:bg-accent [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
				className
			)}
			type="button"
			{...events}
		>
			{icon}
			<span className="flex min-w-0 flex-col gap-0.5">
				<span className="font-medium text-sm">{children}</span>
				<span className="truncate text-[13px] text-muted-foreground">
					{line}
				</span>
			</span>
		</button>
	);
}
