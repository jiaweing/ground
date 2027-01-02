"use client";

import { Button } from "@ground/ui/components/button";
import { Input } from "@ground/ui/components/input";
import { type FormEvent, type RefObject, useId, useRef, useState } from "react";
import { type Opens, SmallDialog } from "@/components/plugins/small-dialog";
import { words } from "@/components/plugins/words";
import { repoFrom } from "@/lib/plugins/sources";

type Add = (repo: string) => Promise<void>;

/** Adds a plugin from a GitHub repo. Closing it calls the download off. */
export function GithubDialog({
	onAdd,
	onOpenChange,
	open,
}: Opens & { onAdd: Add }) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<SmallDialog
			description="Installs the latest release of a repo"
			initialFocus={input}
			onOpenChange={onOpenChange}
			open={open}
			title="Add from GitHub"
		>
			<RepoForm input={input} onAdd={onAdd} />
			<p className="m-0 text-[13px] text-muted-foreground">
				Installs the latest release. You see what the plugin asks for before it
				runs.
			</p>
		</SmallDialog>
	);
}

/** Inside the dialog, so each time it opens it starts empty. */
function RepoForm({
	input,
	onAdd,
}: {
	input: RefObject<HTMLInputElement | null>;
	onAdd: Add;
}) {
	const [typed, setTyped] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<{ text: string; typo: boolean } | null>(
		null
	);
	const inputId = useId();
	const errorId = useId();

	const fail = (text: string, typo: boolean) => {
		setError({ text, typo });
		// A disabled button loses the focus, so it goes where the fix is made.
		input.current?.focus();
	};

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const repo = repoFrom(typed);
		if (!repo) {
			fail("Type it as owner/repo, as in the address on GitHub.", true);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			await onAdd(repo);
		} catch (cause) {
			fail(words(cause), false);
		} finally {
			setBusy(false);
		}
	};

	return (
		<form className="flex flex-col gap-2" onSubmit={submit}>
			<label className="font-medium text-sm" htmlFor={inputId}>
				GitHub repo
			</label>
			<div className="flex gap-2">
				<Input
					aria-describedby={error ? errorId : undefined}
					aria-invalid={error?.typo ?? false}
					autoCapitalize="off"
					autoComplete="off"
					autoCorrect="off"
					id={inputId}
					onChange={(event) => {
						setTyped(event.target.value);
						setError(null);
					}}
					placeholder="owner/repo"
					ref={input}
					spellCheck={false}
					value={typed}
				/>
				<Button
					className="tap-h"
					disabled={busy || typed.trim() === ""}
					type="submit"
				>
					{busy ? "Adding" : "Add"}
				</Button>
			</div>
			{error ? (
				<p
					className="m-0 text-destructive text-sm [overflow-wrap:anywhere]"
					id={errorId}
					role="alert"
				>
					{error.text}
				</p>
			) : null}
		</form>
	);
}
