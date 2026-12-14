import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { AppDownloads, CliDownloads } from "@/components/downloads";

export function getMDXComponents(components?: MDXComponents) {
	return {
		...defaultMdxComponents,
		AppDownloads,
		CliDownloads,
		...components,
	} satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
	type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
