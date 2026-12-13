import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";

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

	// Title, description, then the mark and name at the foot. No rules or
	// bands: space does the separating, as in the app.
	return new ImageResponse(
		<div
			style={{
				backgroundColor: "#0c0c0c",
				color: "white",
				display: "flex",
				flexDirection: "column",
				height: "100%",
				padding: "4rem",
				width: "100%",
			}}
		>
			<p style={{ fontSize: "82px", margin: 0 }}>{page.data.title}</p>
			<p
				style={{
					color: "rgba(240, 240, 240, 0.8)",
					fontSize: "52px",
					margin: 0,
					marginTop: "16px",
				}}
			>
				{page.data.description}
			</p>
			<div
				style={{
					alignItems: "center",
					color: "rgb(244, 241, 234)",
					display: "flex",
					flexDirection: "row",
					gap: "20px",
					marginTop: "auto",
				}}
			>
				{/* biome-ignore lint/performance/noImgElement: the OG renderer draws plain <img> only. */}
				<img alt="" height={56} src={await iconUrl} width={56} />
				<p style={{ fontSize: "56px", margin: 0 }}>{appName}</p>
			</div>
		</div>,
		{ height: 630, width: 1200 }
	);
}

export function generateStaticParams() {
	return source.getPages().map((page) => ({
		lang: page.locale,
		slug: getPageImageUrl(page).segments,
	}));
}
