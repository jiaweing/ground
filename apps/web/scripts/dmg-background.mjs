// Runs before every bundle step (build.beforeBundleCommand in tauri.conf.json).
// On macOS it joins the two DMG background PNGs into one HiDPI TIFF, the only
// form in which Finder picks the @2x picture on a Retina display. The TIFF is
// a build product (git ignores it); the two PNGs next to it are the source.
// On Windows, Linux and Android there is no DMG, so the script does nothing.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const fail = (message) => {
	process.stderr.write(`${message}\n`);
	process.exit(1);
};

if (process.platform !== "darwin") {
	process.exit(0);
}

const dir = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"src-tauri",
	"macos"
);
const standard = join(dir, "dmg-background.png");
const retina = join(dir, "dmg-background@2x.png");
const output = join(dir, "dmg-background.tiff");

for (const file of [standard, retina]) {
	if (!existsSync(file)) {
		fail(`DMG background source is missing: ${file}`);
	}
}

// -cathidpicheck also checks that the second picture is exactly twice the
// first, so a wrong export fails here and not as a blurry window later.
const result = spawnSync(
	"tiffutil",
	["-cathidpicheck", standard, retina, "-out", output],
	{ stdio: "inherit" }
);
if (result.status !== 0 || !existsSync(output)) {
	fail("tiffutil could not build the DMG background TIFF");
}
process.stdout.write(`DMG background written: ${output}\n`);
