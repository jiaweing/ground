"use client";

import { useEffect, useState } from "react";
import type { ViewerProps } from "@/components/file-view/viewer";
import { decodeText } from "@/lib/decode-text";

/** How much of a text file is shown, in bytes. */
const SHOWN = 2_000_000;

/** A plain text file. */
export function TextView({ handle, onFail, onReady }: ViewerProps) {
	const [text, setText] = useState<string | null>(null);
	const [cut, setCut] = useState(false);

	useEffect(() => {
		let gone = false;
		const read = async () => {
			const file = await handle.getFile();
			const bytes = new Uint8Array(await file.slice(0, SHOWN).arrayBuffer());
			if (!gone) {
				setText(decodeText(bytes));
				setCut(file.size > SHOWN);
				onReady();
			}
		};
		read().catch(() => {
			if (!gone) {
				onFail();
			}
		});
		return () => {
			gone = true;
		};
	}, [handle, onFail, onReady]);

	return text === null ? null : (
		<div
			className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]"
			data-slot="file-scroll"
		>
			<div className="mx-auto max-w-[912px] px-5 pt-6 pb-16 md:px-24">
				<pre className="whitespace-pre-wrap break-words font-sans text-base leading-7">
					{text}
				</pre>
				{cut ? (
					<p className="pt-6 text-muted-foreground text-sm">
						The first 2 MB of the file is shown.
					</p>
				) : null}
			</div>
		</div>
	);
}
