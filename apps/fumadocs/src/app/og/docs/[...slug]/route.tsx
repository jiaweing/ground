import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { generateOGImage } from "fumadocs-ui/og";
import { notFound } from "next/navigation";

import { appName, getPageImageUrl } from "@/lib/shared";
import { source } from "@/lib/source";

export const revalidate = false;

// The cards are drawn at build time, so the icon is read from disk once.
const iconUrl = readFile(join(process.cwd(), "public", "ground-icon.png")).then(
	(bytes) => `data:image/png;base64,${bytes.toString("base64")}`
);

export async function GET(
	_req: Request,
	{ params }: RouteContext<"/og/docs/[...slug]">
) {
	const { slug } = await params;
	const page = source.getPage(slug.slice(0, -1));
	if (!page) {
		notFound();
	}

	return generateOGImage({
		description: page.data.description,
		// biome-ignore lint/performance/noImgElement: the OG renderer draws plain <img> only.
		icon: <img alt="" height={48} src={await iconUrl} width={48} />,
		// The green and cream of the Ground icon.
		primaryColor: "rgba(31, 157, 87, 0.3)",
		primaryTextColor: "rgb(244, 241, 234)",
		site: appName,
		title: page.data.title,
	});
}

export function generateStaticParams() {
	return source.getPages().map((page) => ({
		lang: page.locale,
		slug: getPageImageUrl(page).segments,
	}));
}
