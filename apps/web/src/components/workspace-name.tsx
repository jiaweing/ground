import { FolderIcon } from "lucide-react";
import { GroundMark } from "@/components/ground-mark";
import { OWN_PAGES, placeOf, type WorkspaceEntry } from "@/lib/workspaces";

/** Ground's mark for its own pages, a folder for a folder. */
export function WorkspaceIcon({ entry }: { entry: WorkspaceEntry }) {
	return entry.id === OWN_PAGES.id ? (
		<GroundMark className="size-4" />
	) : (
		<FolderIcon />
	);
}

/** A workspace's name, with where it is when another has the same name. */
export function WorkspaceName({
	entries,
	entry,
}: {
	entries: readonly WorkspaceEntry[];
	entry: WorkspaceEntry;
}) {
	const place = placeOf(entry, entries);
	return (
		<span className="flex min-w-0 flex-col">
			<span className="truncate">{entry.name}</span>
			{place ? (
				<span className="truncate text-muted-foreground text-xs">{place}</span>
			) : null}
		</span>
	);
}
