import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
	// Plain static files in `out/`, served by a Cloudflare Worker (wrangler.jsonc).
	images: { unoptimized: true },
	output: "export",
	reactStrictMode: true,
};

export default withMDX(config);
