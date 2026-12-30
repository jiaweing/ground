import { readFileSync } from "node:fs";
import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";
import type { NextConfig } from "next";

const withVarlock = varlockNextConfigPlugin();

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
/** The commit of a build on GitHub Actions. */
const build = process.env.GITHUB_SHA?.slice(0, 7) ?? "dev";

/** Static export: the desktop shell serves these files, there is no Node server at runtime. */
const nextConfig: NextConfig = {
	// Shown on the error screen and in problem reports (src/lib/problems.ts).
	env: { NEXT_PUBLIC_APP_BUILD: build, NEXT_PUBLIC_APP_VERSION: version },
	images: { unoptimized: true },
	output: "export",
	// `scripts/trace.ts` turns a stack from a report back into our own files.
	// Not in the desktop and phone apps, which Tauri builds: they would carry
	// the maps along, and the web build of the same commit has them.
	productionBrowserSourceMaps: !process.env.TAURI_ENV_PLATFORM,
	reactCompiler: true,
	typedRoutes: true,
};

export default withVarlock(nextConfig);
