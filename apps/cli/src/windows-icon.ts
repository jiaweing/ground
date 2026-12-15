// Writes a copy of a Windows .ico with its largest image first, for
// `bun build --windows-icon`.
//
// Bun keeps the icon group of its own exe, which lists one 256x256 image at
// icon id 1, and adds the new group after it. Explorer reads the first group,
// so it takes whatever image ends up at id 1: the .ico's first one. Tauri's
// icon.ico starts at 16x16, which Explorer then blows up to a blurry tile.
// With the 256x256 image first, both groups point at the right picture.
//
// bun src/windows-icon.ts <in.ico> <out.ico>

import { readFile, writeFile } from "node:fs/promises";

const HEADER = 6;
const ENTRY = 16;

export function largestFirst(ico: Uint8Array): Uint8Array {
	const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
	if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) {
		throw new Error("not an .ico file");
	}
	const count = view.getUint16(4, true);
	const images = Array.from({ length: count }, (_, i) => {
		const at = HEADER + ENTRY * i;
		const size = view.getUint32(at + 8, true);
		const offset = view.getUint32(at + 12, true);
		// 0 in the width byte means 256.
		const width = view.getUint8(at) || 256;
		return {
			data: ico.slice(offset, offset + size),
			entry: ico.slice(at, at + ENTRY),
			width,
		};
	});
	const [largest] = [...images].sort((a, b) => b.width - a.width);
	if (!largest) {
		throw new Error("the .ico has no images");
	}
	const sorted = [largest, ...images.filter((image) => image !== largest)];

	const total =
		HEADER + ENTRY * count + sorted.reduce((n, i) => n + i.data.length, 0);
	const out = new Uint8Array(total);
	const outView = new DataView(out.buffer);
	out.set(ico.slice(0, HEADER), 0);
	let offset = HEADER + ENTRY * count;
	for (const [i, image] of sorted.entries()) {
		const at = HEADER + ENTRY * i;
		out.set(image.entry, at);
		outView.setUint32(at + 12, offset, true);
		out.set(image.data, offset);
		offset += image.data.length;
	}
	return out;
}

if (import.meta.main) {
	const [input, output] = process.argv.slice(2);
	if (!(input && output)) {
		console.error("usage: bun src/windows-icon.ts <in.ico> <out.ico>");
		process.exit(1);
	}
	await writeFile(output, largestFirst(new Uint8Array(await readFile(input))));
}
