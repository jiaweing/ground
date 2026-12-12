import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";
import type { NextConfig } from "next";

const withVarlock = varlockNextConfigPlugin();

/** Static export: the desktop shell serves these files, there is no Node server at runtime. */
const nextConfig: NextConfig = {
	images: { unoptimized: true },
	output: "export",
	reactCompiler: true,
	typedRoutes: true,
};

export default withVarlock(nextConfig);
