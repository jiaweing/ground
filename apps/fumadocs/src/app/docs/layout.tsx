import { DocsLayout } from "fumadocs-ui/layouts/docs";

import { MovedSections } from "@/components/moved-sections";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";

export default function Layout({ children }: LayoutProps<"/docs">) {
	return (
		<DocsLayout tree={source.getPageTree()} {...baseOptions()}>
			<MovedSections />
			{children}
		</DocsLayout>
	);
}
