"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import {
	LayoutGridIcon,
	ListIcon,
	ListTreeIcon,
	type LucideIcon,
} from "lucide-react";
import {
	PAGES_VIEWS,
	type PagesView,
	setPagesView,
	usePagesView,
} from "@/lib/pages-view";

interface ViewLook {
	icon: LucideIcon;
	label: string;
}

export const VIEW_LOOKS: Record<PagesView, ViewLook> = {
	grid: { icon: LayoutGridIcon, label: "Grid" },
	list: { icon: ListIcon, label: "List" },
	tree: { icon: ListTreeIcon, label: "Tree" },
};

/** The sidebar's button for how the pages show; its icon is the view in use. */
export function PagesViewMenu({ className }: { className: string }) {
	const view = usePagesView();
	const { icon: Icon, label } = VIEW_LOOKS[view];
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label={`Page view: ${label}`}
				className={className}
				title="Page view"
			>
				<Icon className="size-4" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-40">
				<DropdownMenuRadioGroup
					aria-label="Page view"
					onValueChange={(next) => setPagesView(next as PagesView)}
					value={view}
				>
					{PAGES_VIEWS.map((choice) => {
						const { icon: ChoiceIcon, label: name } = VIEW_LOOKS[choice];
						return (
							<DropdownMenuRadioItem closeOnClick key={choice} value={choice}>
								<ChoiceIcon />
								{name}
							</DropdownMenuRadioItem>
						);
					})}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
