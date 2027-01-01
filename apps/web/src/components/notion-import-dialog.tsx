"use client";

import { topNameOf } from "@ground/core/files/notion";
import { Checkbox } from "@ground/ui/components/checkbox";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { FileArchiveIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { count, SourceRow } from "@/components/import-dialog";
import {
	entriesFrom,
	type Imported,
	importEntries,
	type NotionPlan,
	planNotion,
} from "@/lib/transfer";
import type { Workspace } from "@/lib/workspace";

type Step =
	| { kind: "source" }
	| { kind: "reading" }
	| { kind: "pick"; picked: Set<string>; plan: NotionPlan }
	| { done: number; kind: "progress"; total: number }
	| { databases: number; kind: "result"; result: Imported };

const NOT_NOTION =
	"This zip has no Notion pages. In Notion, open Settings, then Export all workspace content, and choose Markdown & CSV.";

/**
 * Import from Notion (docs/design/app-ui.md): drop the zip Notion's export
 * makes ("Markdown & CSV"), pick the top-level pages, and they land at the
 * top of the workspace with their subpages, images and databases.
 */
export function NotionImportDialog({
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
	const input = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (open) {
			setStep({ kind: "source" });
			setError(null);
		}
	}, [open]);

	const read = async (files: Iterable<File>) => {
		setError(null);
		setStep({ kind: "reading" });
		try {
			const plan = await planNotion(await entriesFrom(files));
			if (!plan || plan.pages === 0) {
				setStep({ kind: "source" });
				setError(NOT_NOTION);
				return;
			}
			setStep({ kind: "pick", picked: new Set(plan.top), plan });
		} catch (cause) {
			setStep({ kind: "source" });
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	};

	const run = async (plan: NotionPlan, picked: ReadonlySet<string>) => {
		const entries = plan.entries.filter((entry) =>
			picked.has(topNameOf(entry.path))
		);
		const databases = plan.databases.filter((path) =>
			picked.has(topNameOf(path))
		).length;
		try {
			setStep({ done: 0, kind: "progress", total: entries.length });
			const result = await importEntries(workspace, entries, (done, total) =>
				setStep({ done, kind: "progress", total })
			);
			setStep({
				databases,
				kind: "result",
				result,
			});
			onImported(null);
		} catch (cause) {
			setStep({ kind: "pick", picked: new Set(picked), plan });
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	};

	return (
		<Dialog
			className="md:w-[560px]"
			description="Bring pages, subpages, images and databases from a Notion export"
			onOpenChange={onOpenChange}
			open={open}
			title="Import from Notion"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">Import from Notion</h2>
				<DialogClose
					aria-label="Close import"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 pb-5">
				{step.kind === "source" || step.kind === "reading" ? (
					<>
						<SourceRow
							className={dragging ? "bg-brand/12" : undefined}
							icon={<FileArchiveIcon />}
							line={
								step.kind === "reading"
									? "Reading the zip"
									: "Drop the zip here or choose a file"
							}
							onClick={() => input.current?.click()}
							onDragLeave={() => setDragging(false)}
							onDragOver={(event) => {
								event.preventDefault();
								setDragging(true);
							}}
							onDrop={(event) => {
								event.preventDefault();
								setDragging(false);
								read(event.dataTransfer.files);
							}}
						>
							Notion export zip
						</SourceRow>
						<input
							accept=".zip"
							className="hidden"
							onChange={(event) => {
								if (event.target.files?.length) {
									read(event.target.files);
								}
								event.target.value = "";
							}}
							ref={input}
							type="file"
						/>
						<p className="m-0 text-[13px] text-muted-foreground">
							In Notion: Settings, Export all workspace content, format Markdown
							& CSV. Databases come in as editable grids, each row its own page.
						</p>
						{error ? (
							<p className="m-0 text-destructive text-sm" role="alert">
								{error}
							</p>
						) : null}
					</>
				) : null}
				{step.kind === "pick" ? (
					<PickStep
						error={error}
						onPick={(picked) => setStep({ ...step, picked })}
						onRun={() => run(step.plan, step.picked)}
						picked={step.picked}
						plan={step.plan}
					/>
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
					<ResultStep
						databases={step.databases}
						onDone={() => {
							onOpenChange(false);
							onImported(step.result.first);
						}}
						result={step.result}
					/>
				) : null}
			</div>
		</Dialog>
	);
}

/** The top-level pages to bring in, all ticked to start. */
function PickStep({
	error,
	onPick,
	onRun,
	picked,
	plan,
}: {
	error: string | null;
	onPick: (picked: Set<string>) => void;
	onRun: () => void;
	picked: ReadonlySet<string>;
	plan: NotionPlan;
}) {
	return (
		<div className="flex flex-col gap-3 pt-1">
			<p className="m-0 font-medium text-sm">
				{count(plan.pages, "page")}
				{plan.databases.length > 0
					? `, ${count(plan.databases.length, "database")}`
					: ""}
			</p>
			<ul className="m-0 flex max-h-72 list-none flex-col overflow-y-auto p-0">
				{plan.top.map((name) => (
					<li key={name}>
						{/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is the control */}
						<label className="tap-h flex h-9 cursor-pointer items-center gap-3 rounded-2xl px-3 text-sm hover:bg-accent">
							<Checkbox
								checked={picked.has(name)}
								onCheckedChange={(checked) => {
									const next = new Set(picked);
									if (checked) {
										next.add(name);
									} else {
										next.delete(name);
									}
									onPick(next);
								}}
							/>
							<span className="truncate">{name}</span>
						</label>
					</li>
				))}
			</ul>
			{error ? (
				<p className="m-0 text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
			<div className="flex justify-end" data-phone-drawer="footer">
				<button
					className="tap-h h-9 rounded-full bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50"
					disabled={picked.size === 0}
					onClick={onRun}
					type="button"
				>
					Import
				</button>
			</div>
		</div>
	);
}

function ResultStep({
	databases,
	onDone,
	result,
}: {
	databases: number;
	onDone: () => void;
	result: Imported;
}) {
	const [showSkipped, setShowSkipped] = useState(false);
	return (
		<div className="flex flex-col gap-3 pt-1">
			<p className="m-0 font-medium text-sm">
				Imported {count(result.pages, "page")}
				{databases > 0 ? `, ${count(databases, "database")}` : ""}
				{result.files > 0 ? ` and ${count(result.files, "file")}` : ""}
			</p>
			{result.skipped.length > 0 ? (
				<div className="flex flex-col gap-1">
					<button
						aria-expanded={showSkipped}
						className="self-start text-[13px] text-muted-foreground underline-offset-2 hover:underline"
						onClick={() => setShowSkipped((shown) => !shown)}
						type="button"
					>
						{count(result.skipped.length, "item")} skipped
					</button>
					{showSkipped ? (
						<ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0 text-[13px]">
							{result.skipped.map((item) => (
								<li className="flex flex-col" key={item.path}>
									<span className="truncate">{item.path}</span>
									<span className="text-muted-foreground">{item.reason}</span>
								</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}
			<div className="flex justify-end" data-phone-drawer="footer">
				<button
					className="tap-h h-9 rounded-full bg-primary px-4 font-medium text-primary-foreground text-sm hover:bg-primary/90"
					onClick={onDone}
					type="button"
				>
					{result.first ? "Open imported pages" : "Done"}
				</button>
			</div>
		</div>
	);
}
