import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { GroundMark } from "@/components/ground-mark";

export const metadata: Metadata = {
	title: "Page not found",
};

/**
 * Shown for any address other than `/`. Ground is one page, so the only way
 * on is back to it. Laid out like the first run screen in workspace-view.tsx.
 */
export default function NotFound() {
	return (
		<main className="flex min-h-dvh items-center justify-center px-5 py-10">
			<div className="flex w-full max-w-[280px] flex-col gap-3">
				<GroundMark className="ml-2 size-8" />
				<div className="flex flex-col gap-1 px-2">
					<h1 className="m-0 font-medium text-foreground text-sm">
						Page not found
					</h1>
					<p className="m-0 text-[13px] text-muted-foreground/70">
						This address has no page in Ground.
					</p>
				</div>
				<Link
					className="flex h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-left text-muted-foreground text-sm outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground md:h-9 [&_svg]:size-4"
					href="/"
				>
					<ArrowLeftIcon />
					Open Ground
				</Link>
			</div>
		</main>
	);
}
