import { z } from "zod";
import { isPublicHost, NO_PERMISSIONS } from "./permissions";

/** Reads and checks a plugin's `manifest.json`. */

/** The id is also the name of the plugin's folder, so nothing in it can leave that folder. */
const ID = /^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$/;
/** Names Windows keeps for devices. */
const DEVICE_NAME = /^(?:aux|con|nul|prn|com\d|lpt\d)$/;
const KEY = /^[a-zA-Z][a-zA-Z0-9-]{0,39}$/;
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/;
/** Line breaks, and marks that hide text or turn its direction around. */
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}]/u;
const MOST_HOSTS = 20;
const MOST_SETTINGS = 30;
const MOST_OPTIONS = 50;

export const isPluginId = (id: string): boolean =>
	ID.test(id) && !DEVICE_NAME.test(id);

/** One line of text that can be seen as it is. */
export const line = (longest: number) =>
	z
		.string()
		.trim()
		.min(1, "is empty")
		.max(longest, `is longer than ${longest} characters`)
		.refine((text) => !HIDDEN.test(text), "has hidden characters");

const version = z
	.string()
	.regex(VERSION, "is not a version such as 1.2.0");

const settingBase = { key: z.string().regex(KEY), label: line(60) };

const setting = z.discriminatedUnion("type", [
	z.strictObject({
		...settingBase,
		default: z.string().max(1000).default(""),
		type: z.literal("text"),
	}),
	z.strictObject({
		...settingBase,
		default: z.number().default(0),
		max: z.number().optional(),
		min: z.number().optional(),
		type: z.literal("number"),
	}),
	z.strictObject({
		...settingBase,
		default: z.boolean().default(false),
		type: z.literal("toggle"),
	}),
	z.strictObject({
		...settingBase,
		default: z.string().max(100).optional(),
		options: z
			.array(z.strictObject({ label: line(60), value: z.string().max(100) }))
			.min(1)
			.max(MOST_OPTIONS),
		type: z.literal("select"),
	}),
]);

const permissions = z
	.strictObject({
		ai: z.boolean().default(false),
		network: z
			.array(
				z
					.string()
					.refine(
						isPublicHost,
						"is not a public host name such as api.example.com"
					)
			)
			.max(MOST_HOSTS)
			.default([]),
		read: z.boolean().default(false),
		write: z.boolean().default(false),
	})
	.default(NO_PERMISSIONS);

const manifest = z.object({
	author: line(60).optional(),
	description: line(200).optional(),
	id: z
		.string()
		.refine(
			isPluginId,
			"must be 2 to 50 lower-case letters, digits and hyphens"
		),
	minAppVersion: version.optional(),
	name: line(40),
	permissions,
	settings: z
		.array(setting)
		.max(MOST_SETTINGS)
		.refine(
			(all) => new Set(all.map(({ key }) => key)).size === all.length,
			"has the same key twice"
		)
		.default([]),
	version,
});

export type Manifest = z.infer<typeof manifest>;
export type Setting = Manifest["settings"][number];

const parseJson = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch (cause) {
		throw new Error("manifest.json is not valid JSON.", { cause });
	}
};

/** The manifest in `text`, or an error that says what is wrong with it. */
export const readManifest = (text: string): Manifest => {
	const read = manifest.safeParse(parseJson(text));
	if (read.success) {
		return read.data;
	}
	const [issue] = read.error.issues;
	const place = issue?.path.join(".");
	throw new Error(
		`manifest.json: ${place ? `${place}: ` : ""}${issue?.message ?? "is not valid"}`
	);
};

/** Above 0 when `left` is the later version, below 0 when `right` is. */
export const compareVersions = (left: string, right: string): number => {
	const [leftMain = "", ...leftRest] = left.split("-");
	const [rightMain = "", ...rightRest] = right.split("-");
	const rightNumbers = rightMain.split(".").map(Number);
	const difference = leftMain
		.split(".")
		.map((part, index) => Number(part) - (rightNumbers[index] ?? 0))
		.find((each) => each !== 0);
	if (difference) {
		return difference;
	}
	const leftEnd = leftRest.join("-");
	const rightEnd = rightRest.join("-");
	if (leftEnd === rightEnd) {
		return 0;
	}
	// 1.0.0-beta comes before 1.0.0.
	if (leftEnd === "" || rightEnd === "") {
		return leftEnd === "" ? 1 : -1;
	}
	return leftEnd.localeCompare(rightEnd, "en", { numeric: true });
};
