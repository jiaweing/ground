"use client";

import type { ExportScope } from "@ground/core/files/transfer";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { DownloadButton } from "@ground/ui/components/download-button";
import { cn } from "@ground/ui/lib/utils";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { download } from "@/lib/download";
import { buildExport } from "@/lib/transfer";
import type { TreeNode, Workspace } from "@/lib/workspace";

type What = "page" | "subpages" | "workspace";

/** The check on the button shows this long before the dialog closes. */
const CLOSE_AFTER_MS = 900;

const plural = (count: number, one: string) =>
	`${count.toLocaleString()} ${one}${count === 1 ? "" : "s"}`;

/**
 * Export (docs/design/app-ui.md, Export): a copy of one page, a page and its
 * subpages, or the whole workspace. One page downloads as its `.md`, more as a zip.
 */
export function ExportDialog({
	onOpenChange,
	open,
	page,
	startWith,
	workspace,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** The open page, when there is one. */
	page: TreeNode | null;
	startWith: "page" | "workspace";
	workspace: Workspace;
}) {
	const [what, setWhat] = useState<What>("workspace");
	const [includeFiles, setIncludeFiles] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const hasSubpages =
		page?.children.some((child) => child.kind !== "file") ?? false;

	useEffect(() => {
		if (open) {
			setWhat(startWith === "page" && page ? "page" : "workspace");
			setError(null);
		}
	}, [open, startWith, page]);

	const options: { label: string; value: What }[] = [
		...(page && page.kind === "page"
			? [{ label: "This page", value: "page" as const }]
			: []),
		...(page && page.kind === "page" && hasSubpages
			? [{ label: "This page and subpages", value: "subpages" as const }]
			: []),
		{ label: "Whole workspace", value: "workspace" },
	];

	// The button fills as the files are read and packed, then folds into a check.
	const run = async (report: (progress: number) => void) => {
		const scope: ExportScope =
			what === "workspace" || !page
				? { kind: "workspace" }
				: { kind: "page", path: page.path, subpages: what === "subpages" };
		setError(null);
		try {
			const workspaceName = workspace.local ? workspace.label : "Ground";
			const name =
				scope.kind === "workspace"
					? workspaceName
					: (page?.title ?? workspaceName);
			const result = await buildExport(
				workspace,
				scope,
				includeFiles,
				name,
				report
			);
			download(result.blob, result.name);
			toast(`Exported ${plural(result.pages, "page")}`);
			setTimeout(() => onOpenChange(false), CLOSE_AFTER_MS);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
			throw cause;
		}
	};

	return (
		<Dialog
			className="md:w-[440px]"
			description="Download a copy of pages as Markdown"
			onOpenChange={onOpenChange}
			open={open}
			title="Export"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">Export</h2>
				<DialogClose
					aria-label="Close export"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-5 pb-5">
				<fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
					<legend className="mb-2 p-0 font-medium text-sm">What</legend>
					<div className="flex flex-col gap-1">
						{options.map((option) => (
							<label
								className={cn(
									"tap-h relative flex h-9 cursor-pointer items-center justify-between gap-2.5 rounded-2xl px-3 text-sm hover:bg-accent has-focus-visible:bg-accent",
									what === option.value && "bg-muted font-medium"
								)}
								key={option.value}
							>
								<input
									checked={what === option.value}
									className="sr-only"
									name="export-what"
									onChange={() => setWhat(option.value)}
									type="radio"
								/>
								{option.label}
								{what === option.value ? (
									<CheckIcon aria-hidden className="size-4 shrink-0" />
								) : null}
							</label>
						))}
					</div>
				</fieldset>
				<div className="flex items-center justify-between gap-4">
					<div className="flex flex-col gap-0.5">
						<span className="font-medium text-sm">
							Include images and files
						</span>
						<span className="text-[13px] text-muted-foreground">
							Files the pages link to
						</span>
					</div>
					<Switch
						checked={includeFiles}
						label="Include images and files"
						onChange={setIncludeFiles}
					/>
				</div>
				<p className="m-0 text-[13px] text-muted-foreground">
					Format: Markdown. More than one file downloads as a zip.
				</p>
				{error ? (
					<p className="m-0 text-destructive text-sm" role="alert">
						{error}
					</p>
				) : null}
				<div className="flex justify-end" data-phone-drawer="footer">
					<DownloadButton
						labels={{
							download: "Export",
							downloaded: "Exported",
							downloading: "Exporting",
							progress: "Export progress",
						}}
						onDownload={run}
						variant="primary"
						width={160}
					/>
				</div>
			</div>
		</Dialog>
	);
}

/** An on or off switch, 36 x 20 px. */
export function Switch({
	checked,
	label,
	onChange,
}: {
	checked: boolean;
	label: string;
	onChange: (checked: boolean) => void;
}) {
	return (
		<button
			aria-checked={checked}
			aria-label={label}
			className={cn(
				"tap-around relative h-5 w-9 shrink-0 rounded-full transition-colors",
				checked ? "bg-brand" : "bg-foreground/20"
			)}
			onClick={() => onChange(!checked)}
			role="switch"
			type="button"
		>
			<span
				className={cn(
					"absolute top-0.5 left-0.5 size-4 rounded-full bg-background transition-transform",
					checked && "translate-x-4"
				)}
			/>
		</button>
	);
}
