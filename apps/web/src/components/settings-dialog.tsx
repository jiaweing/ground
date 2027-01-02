"use client";

import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { Switch } from "@ground/ui/components/switch";
import { cn } from "@ground/ui/lib/utils";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	MonitorIcon,
	MoonIcon,
	SunIcon,
	XIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";
import { ChatModelSection } from "@/components/chat-model-section";
import { GithubMark } from "@/components/github-mark";
import { useCanPickFolder } from "@/components/import-dialog";
import { PluginsSection } from "@/components/plugins/list";
import { SearchModelSection } from "@/components/search-model-section";
import { SecondaryButton } from "@/components/secondary-button";
import { SyncSection } from "@/components/sync-section";
import { VoiceModelSection } from "@/components/voice-model-section";
import { WorkspaceIcon } from "@/components/workspace-name";
import {
	type AppUpdate,
	checkForUpdate,
	installUpdate,
	loadAppUpdate,
	useAppUpdate,
} from "@/lib/app-update";
import { isComputerApp, isDesktop } from "@/lib/desktop-folder";
import { useDesktopWindow } from "@/lib/desktop-window";
import { openDownload, openSource } from "@/lib/help";
import { openReport } from "@/lib/report-dialog";
import {
	previewSeason,
	setSeasonalEffects,
	useSeasonalEffects,
	useSeasonPreview,
} from "@/lib/seasonal-effects";
import { SEASONS, type SeasonId, seasonName } from "@/lib/seasons";
import {
	SIDEBAR_STYLES,
	type SidebarStyle,
	setSidebarStyle,
	useSidebarStyle,
} from "@/lib/sidebar-style";
import type { Workspace } from "@/lib/workspace";
import { OWN_PAGES, type WorkspaceEntry } from "@/lib/workspaces";

const THEMES = [
	{ icon: <SunIcon />, label: "Light", value: "light" },
	{ icon: <MoonIcon />, label: "Dark", value: "dark" },
	{ icon: <MonitorIcon />, label: "System", value: "system" },
] as const;

const STYLE_LABEL: Record<SidebarStyle, string> = {
	floating: "Floating",
	inset: "Inset",
	standard: "Standard",
};

type Section =
	| "ai"
	| "general"
	| "plugins"
	| "sync"
	| "transfer"
	| "workspaces";

const SECTION_KEY = "ground:settings-section";

const SECTIONS: { label: string; value: Section }[] = [
	{ label: "General", value: "general" },
	{ label: "Workspaces", value: "workspaces" },
	{ label: "AI", value: "ai" },
	{ label: "Plugins", value: "plugins" },
	{ label: "Sync", value: "sync" },
	{ label: "Import and export", value: "transfer" },
];

/** The sections this build has: a phone or a browser opens no folders, and only the computer app syncs. */
const sectionsFor = (folders: boolean) =>
	SECTIONS.filter(
		({ value }) =>
			(folders || value !== "workspaces") &&
			(value !== "sync" || (folders && isComputerApp()))
	);

/**
 * Settings (docs/design/app-ui.md, Settings dialog). Only sections that work are
 * listed: General (theme, sidebar style, the season in the desktop title bar, a
 * link to the code, the app's version), Workspaces (where folders can be opened), AI (search and voice models),
 * Plugins, Sync (the computer app) and Import and export. Changes save as they are made. On phones the sheet opens on
 * the list of sections; tapping one pushes it, with a back button.
 */
export function SettingsDialog({
	entries,
	entry,
	onExport,
	onImport,
	onImportNotion,
	onOpenChange,
	onOpenFolder,
	onRemoveWorkspace,
	onSwitchWorkspace,
	open,
	workspace,
}: {
	entries: WorkspaceEntry[];
	/** The open workspace. */
	entry: WorkspaceEntry;
	onExport: () => void;
	onImport: () => void;
	onImportNotion: () => void;
	onOpenChange: (open: boolean) => void;
	/** Null where the browser cannot open a folder. */
	onOpenFolder: (() => void) | null;
	onRemoveWorkspace: (entry: WorkspaceEntry) => void;
	onSwitchWorkspace: (entry: WorkspaceEntry) => void;
	open: boolean;
	workspace: Workspace;
}) {
	const [section, setSection] = useState<Section>("general");
	const folders = onOpenFolder !== null;
	const sections = sectionsFor(folders);
	// Settings opens on the section it showed last, also after a reload.
	useEffect(() => {
		if (open) {
			const saved = localStorage.getItem(SECTION_KEY);
			const known = sectionsFor(folders).find(({ value }) => value === saved);
			if (known) {
				setSection(known.value);
			}
		}
	}, [folders, open]);
	const showSection = (next: Section) => {
		setSection(next);
		localStorage.setItem(SECTION_KEY, next);
	};
	const canPickFolder = useCanPickFolder();
	const [pushed, setPushed] = useState(false);
	const label =
		SECTIONS.find((item) => item.value === section)?.label ?? "General";
	return (
		<Dialog
			className="h-(--bottom-drawer-max-height) md:h-[640px] md:w-[960px] md:flex-row md:bg-sidebar"
			description="Theme, sidebar style, workspaces, search and voice models, plugins, sync, import and export"
			onOpenChange={(next) => {
				if (!next) {
					setPushed(false);
				}
				onOpenChange(next);
			}}
			open={open}
			title="Settings"
		>
			<nav
				aria-label="Settings sections"
				className="hidden w-[220px] shrink-0 flex-col gap-px p-2 text-sidebar-foreground md:flex"
			>
				<p className="m-0 flex h-7 items-center px-2 font-medium text-muted-foreground text-xs">
					Settings
				</p>
				{sections.map((item) => (
					<button
						aria-current={section === item.value ? "page" : undefined}
						className={cn(
							"tap-h flex h-7 items-center rounded-xl px-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:bg-sidebar-accent",
							section === item.value && "bg-sidebar-accent font-medium"
						)}
						key={item.value}
						onClick={() => showSection(item.value)}
						type="button"
					>
						{item.label}
					</button>
				))}
			</nav>
			<div className="flex min-h-0 flex-1 flex-col md:my-2 md:mr-2 md:overflow-hidden md:rounded-2xl md:bg-background md:shadow-sm">
				<div className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-5 md:h-14 md:pr-3 md:pl-8">
					{pushed ? (
						<button
							aria-label="Back to settings"
							className="tap -ml-3 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground md:hidden"
							onClick={() => setPushed(false)}
							type="button"
						>
							<ChevronLeftIcon className="size-5" />
						</button>
					) : null}
					<h2 className="m-0 min-w-0 flex-1 truncate font-medium text-base">
						<span className="md:hidden">{pushed ? label : "Settings"}</span>
						<span className="hidden md:inline">{label}</span>
					</h2>
					<DialogClose
						aria-label="Close settings"
						className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
					>
						<XIcon className="size-4" />
					</DialogClose>
				</div>
				<nav
					aria-label="Settings sections"
					className={cn(
						"flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain px-3 pb-4 md:hidden",
						pushed && "hidden"
					)}
				>
					{sections.map((item) => (
						<button
							className="flex h-11 shrink-0 items-center justify-between gap-3 rounded-2xl px-3 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
							key={item.value}
							onClick={() => {
								showSection(item.value);
								setPushed(true);
							}}
							type="button"
						>
							{item.label}
							<ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
						</button>
					))}
				</nav>
				<div
					className={cn(
						"min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 md:block md:px-8 md:pb-8",
						!pushed && "hidden"
					)}
				>
					<div className="flex max-w-[560px] flex-col gap-5">
						{section === "general" ? (
							<>
								<ThemeRow />
								<SidebarRow />
								<SeasonRow />
								<Row
									label="Source code"
									note="Ground is open source, MIT license"
								>
									<SecondaryButton
										className="flex items-center gap-2"
										onClick={openSource}
									>
										<GithubMark className="size-4" />
										GitHub
									</SecondaryButton>
								</Row>
								<Row
									label="Report a problem"
									note="Opens an issue with the version and the last errors"
								>
									<SecondaryButton
										onClick={() => {
											onOpenChange(false);
											openReport();
										}}
									>
										Report
									</SecondaryButton>
								</Row>
								<VersionRow />
							</>
						) : null}
						{section === "workspaces" && onOpenFolder ? (
							<>
								{entries.map((other) => (
									<WorkspaceRow
										entry={other}
										key={other.id}
										onOpen={
											other.id === entry.id
												? null
												: () => onSwitchWorkspace(other)
										}
										onRemove={() => onRemoveWorkspace(other)}
									/>
								))}
								<SecondaryButton className="self-start" onClick={onOpenFolder}>
									Open a Markdown folder
								</SecondaryButton>
							</>
						) : null}
						{section === "ai" ? (
							<>
								<ChatModelSection />
								<SearchModelSection workspace={workspace} />
								<VoiceModelSection />
							</>
						) : null}
						{section === "plugins" ? <PluginsSection /> : null}
						{section === "sync" && onOpenFolder ? (
							<SyncSection folder={entry.id} onOpenFolder={onOpenFolder} />
						) : null}
						{section === "transfer" ? (
							<>
								<Row
									label="Workspace"
									note={
										workspace.local
											? `The folder ${workspace.label}`
											: `Saved in ${workspace.label}`
									}
								>
									{null}
								</Row>
								<Row
									label="Import Markdown"
									note={
										canPickFolder
											? ".md files, a zip or a folder"
											: ".md files or a zip"
									}
								>
									<SecondaryButton onClick={onImport}>Import</SecondaryButton>
								</Row>
								<Row
									label="Import from Notion"
									note="The zip from Notion's Markdown & CSV export"
								>
									<SecondaryButton onClick={onImportNotion}>
										Import
									</SecondaryButton>
								</Row>
								<Row
									label="Export workspace"
									note="Every page as Markdown, in a zip"
								>
									<SecondaryButton onClick={onExport}>Export</SecondaryButton>
								</Row>
							</>
						) : null}
					</div>
				</div>
			</div>
		</Dialog>
	);
}

function Row({
	children,
	className,
	label,
	note,
}: {
	children: ReactNode;
	className?: string;
	label: string;
	note?: ReactNode;
}) {
	return (
		<div
			className={cn(
				"flex flex-wrap items-center justify-between gap-x-6 gap-y-3",
				className
			)}
		>
			<div className="flex min-w-0 flex-col gap-0.5">
				<span className="font-medium text-sm">{label}</span>
				{note ? (
					<span className="text-[13px] text-muted-foreground">{note}</span>
				) : null}
			</div>
			{children}
		</div>
	);
}

/** One workspace: where it is, Open unless it is the open one, and a way off the list for a folder. */
function WorkspaceRow({
	entry,
	onOpen,
	onRemove,
}: {
	entry: WorkspaceEntry;
	/** Null for the open workspace. */
	onOpen: (() => void) | null;
	onRemove: () => void;
}) {
	const own = entry.id === OWN_PAGES.id;
	const place = own
		? `Saved in ${isDesktop() ? "this app" : "this browser"}`
		: (entry.path ?? "A folder on this device");
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
			<div className="flex min-w-0 flex-1 basis-48 items-center gap-3 [&_svg]:size-4 [&_svg]:shrink-0">
				<WorkspaceIcon entry={entry} />
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="truncate font-medium text-sm">{entry.name}</span>
					<span
						className="truncate text-[13px] text-muted-foreground"
						title={entry.path ?? undefined}
					>
						{place}
					</span>
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-2 max-md:pl-7">
				{onOpen ? (
					<SecondaryButton onClick={onOpen}>Open</SecondaryButton>
				) : (
					<span className="flex items-center gap-1.5 pr-2 text-[13px] text-muted-foreground">
						<CheckIcon className="size-4" />
						Open now
					</span>
				)}
				{own ? null : (
					<SecondaryButton onClick={onRemove}>Remove from list</SecondaryButton>
				)}
			</div>
		</div>
	);
}

type Checked = "failed" | "latest" | null;

const versionNote = (
	update: AppUpdate,
	checked: Checked
): string | undefined => {
	if (update.newer) {
		return update.mode === "manual"
			? `Ground ${update.newer} is out`
			: `Ground ${update.newer} is ready`;
	}
	if (update.phase === "checking") {
		return "Checking for updates";
	}
	if (checked === "latest") {
		return "Ground is up to date";
	}
	if (checked === "failed") {
		return "Could not check for updates";
	}
};

/**
 * The computer app only: the running version, a check for a newer one and the
 * restart that installs it (lib/app-update.ts). A copy from the Windows .msi
 * opens the download page instead; a development build shows its version alone.
 */
function VersionRow() {
	const update = useAppUpdate();
	const [checked, setChecked] = useState<Checked>(null);
	useEffect(() => {
		loadAppUpdate().catch(() => undefined);
	}, []);
	if (!update.version) {
		return null;
	}
	const check = () => {
		setChecked(null);
		checkForUpdate().then(
			(ready) => setChecked(ready ? null : "latest"),
			() => setChecked("failed")
		);
	};
	return (
		<Row
			label={`Version ${update.version}`}
			note={versionNote(update, checked)}
		>
			<VersionAction check={check} update={update} />
		</Row>
	);
}

function ThemeRow() {
	const { setTheme, theme } = useTheme();
	return (
		<Row label="Theme">
			<div className="flex rounded-full bg-muted p-0.5">
				{THEMES.map((option) => (
					<button
						aria-pressed={theme === option.value}
						className={cn(
							"tap-h flex h-8 items-center gap-1.5 rounded-full px-3 text-muted-foreground text-sm hover:text-foreground [&_svg]:size-4",
							theme === option.value &&
								"bg-background font-medium text-foreground"
						)}
						key={option.value}
						onClick={() => setTheme(option.value)}
						type="button"
					>
						{option.icon}
						{option.label}
					</button>
				))}
			</div>
		</Row>
	);
}

/** Desktop only: on phones the sidebar is always a drawer. */
function SidebarRow() {
	const current = useSidebarStyle();
	return (
		<Row
			className="hidden md:flex"
			label="Sidebar style"
			note="How the page list sits beside the page"
		>
			<div className="flex w-full gap-3">
				{SIDEBAR_STYLES.map((style) => (
					<button
						aria-pressed={current === style}
						className="group flex flex-col items-start gap-2 text-left outline-none"
						key={style}
						onClick={() => setSidebarStyle(style)}
						type="button"
					>
						<span
							className={cn(
								"block rounded-2xl p-2.5",
								current === style
									? "bg-foreground/15"
									: "bg-foreground/5 group-hover:bg-foreground/10 group-focus-visible:bg-foreground/10"
							)}
						>
							<StylePreview style={style} />
						</span>
						<span
							className={cn(
								"text-[13px]",
								current === style
									? "font-medium text-foreground"
									: "text-muted-foreground"
							)}
						>
							{STYLE_LABEL[style]}
						</span>
					</button>
				))}
			</div>
		</Row>
	);
}

const SEASON_ITEMS = SEASONS.map((season) => ({
	label: seasonName(season),
	value: season.id,
}));

/** The desktop app only: the season in the title bar, and a look at each one. */
function SeasonRow() {
	const desktop = useDesktopWindow();
	const on = useSeasonalEffects();
	const previewing = useSeasonPreview() !== null;
	const [picked, setPicked] = useState<SeasonId>("christmas");
	if (!desktop) {
		return null;
	}
	return (
		<Row
			label="Seasonal effects"
			note={
				<>
					<span className="motion-reduce:hidden">
						Festive effects in the title bar on special dates
					</span>
					<span className="hidden motion-reduce:inline">
						Hidden while this computer is set to reduce motion
					</span>
				</>
			}
		>
			<Switch
				aria-label="Seasonal effects"
				checked={on}
				onCheckedChange={setSeasonalEffects}
			/>
			<div className="flex w-full items-center gap-2 motion-reduce:hidden">
				<Select
					items={SEASON_ITEMS}
					onValueChange={(id) => {
						if (id) {
							setPicked(id);
						}
					}}
					value={picked}
				>
					<SelectTrigger aria-label="Season to preview" className="h-8 flex-1">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{SEASON_ITEMS.map(({ label, value }) => (
							<SelectItem key={value} value={value}>
								{label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<SecondaryButton
					disabled={previewing}
					onClick={() => previewSeason(picked)}
				>
					{previewing ? "Previewing" : "Preview"}
				</SecondaryButton>
			</div>
		</Row>
	);
}

/** A small drawing of each style, in the app's own fills, on the tile of its button. */
function StylePreview({ style }: { style: SidebarStyle }) {
	const lines = (
		<span className="flex flex-col gap-1 p-1.5">
			<span className="h-1 w-8 rounded-full bg-foreground/20" />
			<span className="h-1 w-6 rounded-full bg-foreground/15" />
			<span className="h-1 w-7 rounded-full bg-foreground/15" />
		</span>
	);
	const page = (
		<span className="flex flex-col gap-1 p-2.5">
			<span className="h-1.5 w-12 rounded-full bg-foreground/30" />
			<span className="h-1 w-16 rounded-full bg-foreground/15" />
			<span className="h-1 w-14 rounded-full bg-foreground/15" />
		</span>
	);
	return (
		<span
			className={cn(
				"flex h-[76px] w-[124px] overflow-hidden rounded-lg shadow-sm",
				style === "inset" ? "bg-muted" : "bg-background"
			)}
		>
			{style === "standard" ? (
				<>
					<span className="w-[42px] shrink-0">{lines}</span>
					<span className="flex-1">{page}</span>
				</>
			) : null}
			{style === "inset" ? (
				<>
					<span className="w-[42px] shrink-0">{lines}</span>
					<span className="my-1 mr-1 flex-1 rounded-sm bg-background shadow-sm">
						{page}
					</span>
				</>
			) : null}
			{style === "floating" ? (
				<>
					<span className="my-1 ml-1 w-[40px] shrink-0 rounded-sm bg-muted shadow-sm">
						{lines}
					</span>
					<span className="flex-1">{page}</span>
				</>
			) : null}
		</span>
	);
}

function VersionAction({
	check,
	update,
}: {
	check: () => void;
	update: AppUpdate;
}) {
	if (update.mode === "off") {
		return null;
	}
	if (!update.newer) {
		return (
			<SecondaryButton disabled={update.phase === "checking"} onClick={check}>
				Check for updates
			</SecondaryButton>
		);
	}
	if (update.mode === "manual") {
		return <SecondaryButton onClick={openDownload}>Download</SecondaryButton>;
	}
	return (
		<SecondaryButton
			disabled={update.phase === "installing"}
			onClick={() => {
				installUpdate().catch(() => undefined);
			}}
		>
			Restart to update
		</SecondaryButton>
	);
}
