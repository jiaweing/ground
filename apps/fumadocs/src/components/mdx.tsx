import Link, { type LinkProps } from "fumadocs-core/link";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { AppDownloads, CliDownloads } from "@/components/downloads";
import { Shot } from "@/components/shot";
import { isOwnSite } from "@/lib/shared";

/** Links to our own sites (the app) open in the same tab, not a new one. */
export function DocsLink({ external, ...props }: LinkProps) {
	return (
		<Link {...props} external={isOwnSite(props.href) ? false : external} />
	);
}

export function getMDXComponents(components?: MDXComponents) {
	return {
		...defaultMdxComponents,
		AppDownloads,
		a: DocsLink,
		CliDownloads,
		Shot,
		Tab,
		Tabs,
		...components,
	} satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
	type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
