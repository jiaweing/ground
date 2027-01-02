import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
	// The styles are in each page, so its text does not wait for a second file
	// that shares a slow phone's line with the scripts.
	experimental: { inlineCss: true },
	// Plain static files in `out/`, served by a Cloudflare Worker (wrangler.jsonc).
	images: { unoptimized: true },
	output: "export",
	reactStrictMode: true,
};

export default withMDX(config);
