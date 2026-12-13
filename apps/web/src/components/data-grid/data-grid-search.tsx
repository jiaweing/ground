"use client";

import { Button } from "@ground/ui/components/button";
import { Input } from "@ground/ui/components/input";
import type { ReactTable, RowData } from "@tanstack/react-table";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import * as React from "react";
import { useDebouncedCallback } from "@/hooks/use-debounced-callback";
import type { DataGridFeatures } from "@/lib/data-grid-features";

interface DataGridSearchProps<TData extends RowData> {
	table: ReactTable<DataGridFeatures, TData, unknown>;
}

export function DataGridSearch<TData extends RowData>({
	table,
}: DataGridSearchProps<TData>) {
	return (
		<table.Subscribe
			selector={(state) => ({
				matchCount: table.getSearchMatches().length,
				matchIndex: state.searchMatchIndex,
				searchOpen: state.searchOpen,
				searchQuery: state.searchQuery,
			})}
		>
			{(searchState) => (
				<DataGridSearchContent table={table} {...searchState} />
			)}
		</table.Subscribe>
	);
}

interface DataGridSearchContentProps<TData extends RowData>
	extends DataGridSearchProps<TData> {
	matchCount: number;
	matchIndex: number;
	searchOpen: boolean;
	searchQuery: string;
}

const DataGridSearchContent = React.memo(
	DataGridSearchContentImpl,
	(prev, next) => {
		if (prev.table !== next.table) {
			return false;
		}
		if (prev.searchOpen !== next.searchOpen) {
			return false;
		}

		if (!next.searchOpen) {
			return true;
		}

		return (
			prev.matchIndex === next.matchIndex && prev.matchCount === next.matchCount
		);
	}
) as typeof DataGridSearchContentImpl;

function DataGridSearchContentImpl<TData extends RowData>({
	table,
	searchOpen,
	searchQuery,
	matchIndex,
	matchCount,
}: DataGridSearchContentProps<TData>) {
	const inputRef = React.useRef<HTMLInputElement>(null);
	const isComposingRef = React.useRef(false);
	const [hasQuery, setHasQuery] = React.useState(searchQuery.length > 0);
	const [prevSearchOpen, setPrevSearchOpen] = React.useState(searchOpen);
	if (searchOpen !== prevSearchOpen) {
		setPrevSearchOpen(searchOpen);
		if (!searchOpen) {
			setHasQuery(false);
		}
	}

	React.useEffect(() => {
		if (searchOpen) {
			requestAnimationFrame(() => {
				inputRef.current?.focus();
			});
			return;
		}

		isComposingRef.current = false;
	}, [searchOpen]);

	React.useEffect(() => {
		if (!searchOpen) {
			return;
		}

		function onEscape(event: KeyboardEvent) {
			if (event.key === "Escape") {
				event.preventDefault();
				table.closeSearch();
			}
		}

		document.addEventListener("keydown", onEscape);

		return () => document.removeEventListener("keydown", onEscape);
	}, [searchOpen, table]);

	const debouncedSearch = useDebouncedCallback((query: string) => {
		table.setSearchQuery(query);
	}, 150);

	function onCompositionStart() {
		isComposingRef.current = true;
	}

	function onCompositionEnd(event: React.CompositionEvent<HTMLInputElement>) {
		isComposingRef.current = false;
		const value = event.currentTarget.value;
		setHasQuery(value.length > 0);
		debouncedSearch(value);
	}

	function onKeyDown(event: React.KeyboardEvent) {
		event.stopPropagation();

		if (event.key === "Enter") {
			if (event.nativeEvent.isComposing) {
				return;
			}
			event.preventDefault();
			if (event.shiftKey) {
				table.goToPrevSearchMatch();
			} else {
				table.goToNextSearchMatch();
			}
		}
	}

	function onChange(event: React.ChangeEvent<HTMLInputElement>) {
		if (isComposingRef.current) {
			return;
		}
		const value = event.target.value;
		setHasQuery(value.length > 0);
		debouncedSearch(value);
	}

	function onClose() {
		table.closeSearch();
	}

	function onPrevMatch() {
		table.goToPrevSearchMatch();
	}

	function onNextMatch() {
		table.goToNextSearchMatch();
	}

	if (!searchOpen) {
		return null;
	}

	return (
		<div
			className="fade-in-0 slide-in-from-top-2 absolute inset-e-4 top-4 z-50 flex animate-in flex-col gap-2 rounded-lg border bg-background p-2 shadow-lg"
			data-slot="data-grid-search"
			role="search"
		>
			<div className="flex items-center gap-2">
				<Input
					aria-label="Find in table"
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					className="w-64"
					defaultValue={searchQuery}
					onChange={onChange}
					onCompositionEnd={onCompositionEnd}
					onCompositionStart={onCompositionStart}
					onKeyDown={onKeyDown}
					placeholder="Find in table..."
					ref={inputRef}
					spellCheck={false}
				/>
				<div className="flex items-center gap-1">
					<Button
						aria-label="Previous match"
						className="size-7"
						disabled={matchCount === 0}
						onClick={onPrevMatch}
						onPointerDown={onTriggerPointerDown}
						size="icon"
						variant="ghost"
					>
						<ChevronUp />
					</Button>
					<Button
						aria-label="Next match"
						className="size-7"
						disabled={matchCount === 0}
						onClick={onNextMatch}
						onPointerDown={onTriggerPointerDown}
						size="icon"
						variant="ghost"
					>
						<ChevronDown />
					</Button>
					<Button
						aria-label="Close search"
						className="size-7"
						onClick={onClose}
						size="icon"
						variant="ghost"
					>
						<X />
					</Button>
				</div>
			</div>
			<div
				className="flex items-center gap-1 whitespace-nowrap text-muted-foreground text-xs"
				role="status"
			>
				{matchCount > 0 ? (
					<span>{`${matchIndex + 1} of ${matchCount}`}</span>
				) : hasQuery ? (
					<span>No results</span>
				) : (
					<span>Type to search</span>
				)}
			</div>
		</div>
	);
}

function onTriggerPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
	const target = event.target;
	if (!(target instanceof HTMLElement)) {
		return;
	}
	if (target.hasPointerCapture(event.pointerId)) {
		target.releasePointerCapture(event.pointerId);
	}

	// Keeps the trigger from taking focus from the input.
	if (event.button === 0 && !event.ctrlKey && event.pointerType === "mouse") {
		event.preventDefault();
	}
}
