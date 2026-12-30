"use client";

import { Lightbox } from "@ground/ui/components/lightbox";
import type { TElement } from "platejs";
import { useState } from "react";
import { captionOf } from "../lib/page-images";
import { useFileUrl } from "./elements";

/** The page's pictures over the whole window, from the one that was clicked. */
export function PageLightbox({
	images,
	onClosed,
	start,
}: {
	images: readonly TElement[];
	onClosed: () => void;
	start: number;
}) {
	const [index, setIndex] = useState(start);
	const image = images[index];
	const src = useFileUrl(
		typeof image?.url === "string" ? image.url : undefined
	);
	return (
		<Lightbox
			caption={image ? captionOf(image) : ""}
			count={images.length}
			index={index}
			onClosed={onClosed}
			onIndex={setIndex}
			src={src}
		/>
	);
}
