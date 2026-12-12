"use client";

import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { cn } from "@ground/ui/lib/utils";
import { MonitorIcon, MoonIcon, SunIcon, XIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { type ReactNode, useState } from "react";
import { SearchModelSection } from "@/components/search-model-section";
import { SecondaryButton } from "@/components/secondary-button";
import { VoiceModelSection } from "@/components/voice-model-section";
import {
	SIDEBAR_STYLES,
	type SidebarStyle,
	setSidebarStyle,
	useSidebarStyle,
} from "@/lib/sidebar-style";
import type { Workspace } from "@/lib/workspace";

const onMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** `Ctrl ,`, or `⌘,` on a Mac. */
export const settingsShortcut = (): string => (onMac() ? "⌘," : "Ctrl ,");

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

type Section = "ai" | "general" | "transfer";

const SECTIONS: { label: string; value: Section }[] = [
	{ label: "General", value: "general" },
	{ label: "AI", value: "ai" },
	{ label: "Import and export", value: "transfer" },
];

/**
 * Settings (docs/design/app-ui.md, Settings dialog). Only sections that work are
 * listed: General (theme, sidebar style), AI (search model) and Import and
 * export. Changes save as they are made.
 */
export function SettingsDialog({
	onExport,
	onImport,
	onOpenChange,
	open,
	workspace,
}: {
	onExport: () => void;
	onImport: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	workspace: Workspace;
}) {
	const [section, setSection] = useState<Section>("general");
	const label =
		SECTIONS.find((item) => item.value === section)?.label ?? "General";
	return (
		<Dialog
			className="md:h-[640px] md:w-[960px] md:flex-row md:bg-sidebar"
			description="Theme, sidebar style, search model, import and export"
			onOpenChange={onOpenChange}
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
				{SECTIONS.map((item) => (
					<button
						aria-current={section === item.value ? "page" : undefined}
						className={cn(
							"flex h-7 items-center rounded-md px-2 text-left text-sm hover:bg-sidebar-accent",
							section === item.value && "bg-sidebar-accent font-medium"
						)}
						key={item.value}
						onClick={() => setSection(item.value)}
						type="button"
					>
						{item.label}
					</button>
				))}
			</nav>
			<div className="flex min-h-0 flex-1 flex-col md:my-2 md:mr-2 md:overflow-hidden md:rounded-xl md:bg-background md:shadow-sm md:ring-1 md:ring-foreground/10">
				<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5 md:h-14 md:pr-3 md:pl-8">
					<h2 className="m-0 font-semibold text-base">
						<span className="md:hidden">Settings</span>
						<span className="hidden md:inline">{label}</span>
					</h2>
					<DialogClose
						aria-label="Close settings"
						className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
					>
						<XIcon className="size-4" />
					</DialogClose>
				</div>
				<div
					aria-label="Settings sections"
					className="flex shrink-0 gap-1 overflow-x-auto px-5 pb-3 md:hidden"
					role="tablist"
				>
					{SECTIONS.map((item) => (
						<button
							aria-selected={section === item.value}
							className={cn(
								"h-8 shrink-0 rounded-md px-3 text-muted-foreground text-sm",
								section === item.value
									? "bg-muted font-medium text-foreground"
									: "hover:text-foreground"
							)}
							key={item.value}
							onClick={() => setSection(item.value)}
							role="tab"
							type="button"
						>
							{item.label}
						</button>
					))}
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 md:px-8 md:pb-8">
					<div className="flex max-w-[560px] flex-col gap-5">
						{section === "general" ? (
							<>
								<ThemeRow />
								<SidebarRow />
							</>
						) : null}
						{section === "ai" ? (
							<>
								<SearchModelSection workspace={workspace} />
								<VoiceModelSection />
							</>
						) : null}
						{section === "transfer" ? (
							<>
								<Row
									label="Workspace"
									note={
										workspace.local
											? `The folder ${workspace.label}`
											: "Kept in this browser"
									}
								>
									{null}
								</Row>
								<Row
									label="Import Markdown"
									note=".md files, a zip or a folder"
								>
									<SecondaryButton onClick={onImport}>Import</SecondaryButton>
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
	note?: string;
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

function ThemeRow() {
	const { setTheme, theme } = useTheme();
	return (
		<Row label="Theme">
			<div className="flex rounded-md bg-muted p-0.5">
				{THEMES.map((option) => (
					<button
						aria-pressed={theme === option.value}
						className={cn(
							"flex h-8 items-center gap-1.5 rounded-sm px-3 text-muted-foreground text-sm hover:text-foreground [&_svg]:size-4",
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
						className="group flex flex-col items-start gap-2 text-left"
						key={style}
						onClick={() => setSidebarStyle(style)}
						type="button"
					>
						<span
							className={cn(
								"block rounded-lg p-0.5 ring-1 ring-foreground/10 group-hover:ring-foreground/25",
								current === style &&
									"ring-2 ring-foreground group-hover:ring-foreground"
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

/** A small drawing of each style, in the app's own fills. */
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
				"flex h-[76px] w-[124px] overflow-hidden rounded-md",
				style === "inset" ? "bg-muted" : "bg-background"
			)}
		>
			{style === "standard" ? (
				<>
					<span className="w-[42px] shrink-0 bg-muted">{lines}</span>
					<span className="flex-1">{page}</span>
				</>
			) : null}
			{style === "inset" ? (
				<>
					<span className="w-[42px] shrink-0">{lines}</span>
					<span className="my-1 mr-1 flex-1 rounded-sm bg-background shadow-sm ring-1 ring-foreground/10">
						{page}
					</span>
				</>
			) : null}
			{style === "floating" ? (
				<>
					<span className="my-1 ml-1 w-[40px] shrink-0 rounded-sm bg-muted shadow-sm ring-1 ring-foreground/10">
						{lines}
					</span>
					<span className="flex-1">{page}</span>
				</>
			) : null}
		</span>
	);
}
