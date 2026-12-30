/**
 * Turns the stack of a problem report back into our own files and lines
 * (docs/plan.md, Problem reports). Needs the web build of the commit in the
 * report: the live site when that is what it runs, or an export with its maps.
 * Usage: bun scripts/trace.ts <site address or out folder> < report.txt
 */
import { join } from "node:path";
import { file, stdin } from "bun";

interface SourceMap {
	mappings?: string;
	sections?: { map: SourceMap; offset: { column: number; line: number } }[];
	sources?: string[];
}

const FRAME = /(\/_next\/\S+?):(\d+):(\d+)/;
const FRAMES = new RegExp(FRAME, "g");
const MAP_NAME = /\/\/# sourceMappingURL=(\S+)\s*$/;
const WEB = /^https?:/;
const DIGITS =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of one mapping: base64 digits of 5 bits, the sign in the last bit. */
const numbersOf = (segment: string): number[] => {
	const numbers: number[] = [];
	let value = 0;
	let scale = 1;
	for (const letter of segment) {
		const digit = DIGITS.indexOf(letter);
		value += (digit % 32) * scale;
		scale *= 32;
		if (digit < 32) {
			const size = Math.floor(value / 2);
			numbers.push(value % 2 === 1 ? -size : size);
			value = 0;
			scale = 1;
		}
	}
	return numbers;
};

/** The file and line that a place in a built script came from. Lines count from 1, columns from 0. */
export const originalPlace = (
	map: SourceMap,
	line: number,
	column: number
): string | null => {
	if (map.sections) {
		const section = map.sections.findLast(
			({ offset: start }) =>
				start.line < line - 1 ||
				(start.line === line - 1 && start.column <= column)
		);
		if (!section) {
			return null;
		}
		const { offset } = section;
		const sameLine = offset.line === line - 1;
		return originalPlace(
			section.map,
			line - offset.line,
			sameLine ? column - offset.column : column
		);
	}
	let source = 0;
	let sourceLine = 0;
	let found: string | null = null;
	const lines = (map.mappings ?? "").split(";").slice(0, line);
	for (const [index, segments] of lines.entries()) {
		let built = 0;
		for (const segment of segments.split(",").filter(Boolean)) {
			const [step = 0, sourceStep, lineStep = 0] = numbersOf(segment);
			built += step;
			source += sourceStep ?? 0;
			sourceLine += lineStep;
			if (index === line - 1 && built <= column) {
				found =
					sourceStep === undefined
						? null
						: `${map.sources?.[source]}:${sourceLine + 1}`;
			}
		}
	}
	return found;
};

/** Each frame of the report with the file and line it came from. */
export const trace = async (from: string, report: string) => {
	const read = async (path: string): Promise<string> => {
		if (!WEB.test(from)) {
			return file(join(from, path)).text();
		}
		const response = await fetch(new URL(path, from));
		if (!response.ok) {
			throw new Error(`${path} is not on ${from} (${response.status})`);
		}
		return response.text();
	};
	const placeOf = async (frame: string): Promise<string> => {
		const [, script = "", line, column] = FRAME.exec(frame) ?? [];
		const name = MAP_NAME.exec(await read(script))?.[1];
		if (!name) {
			return "no source map";
		}
		const map = JSON.parse(await read(join(script, "..", name)));
		// A browser counts columns from 1.
		return originalPlace(map, Number(line), Number(column) - 1) ?? "unknown";
	};
	const frames = report.match(FRAMES) ?? [];
	return await Promise.all(
		frames.map(async (frame) => `${frame} is ${await placeOf(frame)}`)
	);
};

if (import.meta.main) {
	const [from] = process.argv.slice(2);
	if (!from) {
		throw new Error("Usage: bun scripts/trace.ts <site or folder> < report");
	}
	console.log((await trace(from, await stdin.text())).join("\n"));
}
