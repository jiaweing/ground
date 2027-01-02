"use client";

import { Dialog } from "@ground/ui/components/dialog";
import { Drawer } from "@ground/ui/components/drawer";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { XIcon } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { PluginView } from "@/components/plugin-view";
import { useMedia } from "@/lib/ask";
import {
	chatReady,
	markWorks,
	streamChat,
	useChatModel,
} from "@/lib/chat-model";
import { findPath } from "@/lib/page-rows";
import {
	closePanel,
	openPlugins,
	pageOpened,
	pagesChanged,
} from "@/lib/plugins/host";
import { onPageSaved, type OpenPanel, usePlugins } from "@/lib/plugins/state";
import { askPanelClass } from "@/lib/sidebar-layout";
import { useSidebarStyle } from "@/lib/sidebar-style";
import type { TreeNode, Workspace } from "@/lib/workspace";

/**
 * Runs the plugins of the open workspace and shows the panel one of them
 * opened, in the place of Ask AI: one of the two is open at a time.
 */
export function Plugins({
	asking,
	currentPath,
	flushPage,
	onAskingChange,
	onOpenPage,
	tree,
	workspace,
}: {
	/** Whether Ask AI is open. */
	asking: boolean;
	currentPath: string | null;
	flushPage: RefObject<(() => Promise<void>) | null>;
	onAskingChange: (open: boolean) => void;
	onOpenPage: (path: string) => Promise<void>;
	tree: readonly TreeNode[];
	workspace: Workspace;
}) {
	const model = useChatModel();
	const latest = useRef({ currentPath, model, onOpenPage, tree });
	useEffect(() => {
		latest.current = { currentPath, model, onOpenPage, tree };
	}, [currentPath, model, onOpenPage, tree]);

	useEffect(
		() =>
			openPlugins({
				ask: async (question, system, signal) => {
					const { model: saved } = latest.current;
					if (!(saved.settings && chatReady(saved))) {
						throw new Error("No AI model is set up in the settings.");
					}
					const reply = await streamChat(
						saved.settings,
						system,
						[{ content: question, role: "user" }],
						() => undefined,
						signal
					);
					markWorks();
					return reply;
				},
				currentPath: () => latest.current.currentPath,
				flush: async () => {
					await flushPage.current?.();
				},
				openPage: (path) => latest.current.onOpenPage(path),
				tree: () => latest.current.tree,
				workspace,
			}),
		[flushPage, workspace]
	);

	const node = currentPath ? findPath(tree, currentPath)?.at(-1) : undefined;
	const path = node?.kind === "page" ? node.path : null;
	const title = node?.title ?? "";
	useEffect(() => {
		pageOpened(path === null ? null : { path, title });
	}, [path, title]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new tree is what is told
	useEffect(() => {
		pagesChanged();
	}, [tree]);
	useEffect(() => onPageSaved(pagesChanged), []);

	const { panel } = usePlugins();
	const open = panel !== null;
	useEffect(() => {
		if (open) {
			onAskingChange(false);
		}
	}, [onAskingChange, open]);
	useEffect(() => {
		if (asking) {
			closePanel();
		}
	}, [asking]);

	return <PluginPanel panel={panel} />;
}

/** The same places as Ask AI has: a panel on the right, a side sheet or a bottom drawer. */
function PluginPanel({ panel }: { panel: OpenPanel | null }) {
	const wide = useMedia("(min-width: 1100px)");
	const phone = usePhone();
	const sidebarStyle = useSidebarStyle();
	// What was open stays there while its sheet slides away.
	const [shown, setShown] = useState(panel);
	if (panel && panel !== shown) {
		setShown(panel);
	}
	const open = panel !== null;
	const title = shown?.title ?? "Plugin";

	const header = (
		<div
			className="flex h-11 pointer-coarse:h-12 shrink-0 items-center gap-2 pr-2 pl-4"
			data-tauri-drag-region
		>
			<h2
				className="m-0 min-w-0 max-w-3/5 truncate font-medium text-sm"
				data-tauri-drag-region
			>
				{title}
			</h2>
			<span
				className="min-w-0 flex-1 truncate text-muted-foreground text-xs"
				data-tauri-drag-region
			>
				{shown?.pluginName === title ? null : shown?.pluginName}
			</span>
			<button
				aria-label="Close"
				className="tap flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
				onClick={closePanel}
				title="Close"
				type="button"
			>
				<XIcon className="size-4" />
			</button>
		</div>
	);
	// Another panel gets a frame of its own, so nothing of the one before is left.
	const view = shown ? (
		<PluginView
			key={`${shown.plugin}:${shown.id}`}
			onClose={closePanel}
			panel={shown}
		/>
	) : null;

	if (phone) {
		return (
			<Dialog
				className="h-(--bottom-drawer-max-height)"
				description={`A panel of the plugin ${shown?.pluginName ?? ""}`}
				onOpenChange={(next) => {
					if (!next) {
						closePanel();
					}
				}}
				open={open}
				title={title}
			>
				{header}
				<div className="min-h-0 flex-1">{view}</div>
			</Dialog>
		);
	}
	if (!wide) {
		return (
			<Drawer
				className="w-[min(92vw,400px)]"
				header={header}
				label={title}
				onClose={closePanel}
				open={open}
				side="right"
			>
				{view}
			</Drawer>
		);
	}
	if (!open) {
		return null;
	}
	return (
		<aside
			aria-label={title}
			className={askPanelClass(sidebarStyle)}
			data-slot="plugin-panel"
		>
			{header}
			<div className="min-h-0 flex-1">{view}</div>
		</aside>
	);
}
