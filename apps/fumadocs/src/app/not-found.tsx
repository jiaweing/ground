import { HomeLayout } from "fumadocs-ui/layouts/home";
import Link from "next/link";

import { baseOptions } from "@/lib/layout.shared";
import { docsRoute } from "@/lib/shared";

export default function NotFound() {
	return (
		<HomeLayout {...baseOptions()}>
			<main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
				<h1 className="font-semibold text-2xl">Page not found</h1>
				<p className="text-fd-muted-foreground">
					This address has no page in the Ground docs.
				</p>
				<Link
					className="rounded-md bg-fd-secondary px-3 py-1.5 font-medium text-sm hover:bg-fd-accent"
					href={docsRoute}
				>
					Open the docs
				</Link>
			</main>
		</HomeLayout>
	);
}
