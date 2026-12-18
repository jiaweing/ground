/**
 * One made-up file of each kind Ground opens, for the file scenes: built here
 * so no binary files sit in the repository.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

const load = createRequire(
	fileURLToPath(new URL("../../apps/web/package.json", import.meta.url))
);

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELATIONSHIPS =
	"http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

/** An Office file is a zip of XML parts. */
const office = (parts: Record<string, string>): Buffer => {
	const { strToU8, zipSync } = load("fflate") as typeof import("fflate");
	return Buffer.from(
		zipSync(
			Object.fromEntries(
				Object.entries(parts).map(([name, xml]) => [name, strToU8(XML + xml)])
			)
		)
	);
};

/** A zip of files by path, as an export or an archive tool makes it. */
export const zip = (files: Record<string, string | Buffer>): Buffer => {
	const { strToU8, zipSync } = load("fflate") as typeof import("fflate");
	return Buffer.from(
		zipSync(
			Object.fromEntries(
				Object.entries(files).map(([name, data]) => [
					name,
					typeof data === "string" ? strToU8(data) : new Uint8Array(data),
				])
			)
		)
	);
};

/** `[type, target]` for each relationship, numbered rId1, rId2... */
const relations = (list: [string, string, boolean?][]): string =>
	`<Relationships xmlns="${PACKAGE}/relationships">${list
		.map(
			([type, target, external], index) =>
				`<Relationship Id="rId${index + 1}" Type="${RELATIONSHIPS}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`
		)
		.join("")}</Relationships>`;

const contentTypes = (main: string, parts: [string, string][]): string => {
	const base = `application/vnd.openxmlformats-officedocument.${main}`;
	return `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts
		.map(
			([part, type]) =>
				`<Override PartName="${part}" ContentType="${type.startsWith("application/") ? type : `${base}.${type}+xml`}"/>`
		)
		.join("")}</Types>`;
};

const word = (): Buffer => {
	const run = (text: string, look = "") =>
		`<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
	const paragraph = (runs: string, kind = "") =>
		`<w:p>${kind ? `<w:pPr><w:pStyle w:val="${kind}"/></w:pPr>` : ""}${runs}</w:p>`;
	const cell = (text: string, head: boolean) =>
		`<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EEF7"/>' : ""}</w:tcPr>${paragraph(run(text, head ? "<w:b/>" : ""))}</w:tc>`;
	const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
		.map(
			(side) =>
				`<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B8C2D0"/>`
		)
		.join("");
	const table = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>${[
		["Day", "Walk", "Distance"],
		["Friday", "Harbour to lighthouse", "6 km"],
		["Saturday", "Cliff path", "14 km"],
		["Sunday", "Old town", "4 km"],
	]
		.map(
			(row, index) =>
				`<w:tr>${row.map((text) => cell(text, index === 0)).join("")}</w:tr>`
		)
		.join("")}</w:tbl>`;
	const body = [
		paragraph(run("Walking weekend"), "Title"),
		paragraph(
			run("Three days on the coast, with ") +
				run("one long walk", "<w:b/>") +
				run(" and two short ones. The ") +
				`<w:hyperlink r:id="rId2">${run("tide times", '<w:color w:val="1F5FBF"/><w:u w:val="single"/>')}</w:hyperlink>` +
				run(" decide when the beach path is open.")
		),
		paragraph(run("Plan"), "Heading1"),
		table,
		paragraph(run("What to bring"), "Heading1"),
		paragraph(
			run(
				"Boots that have been worn before, a light rain jacket, two litres of water and a paper map. The cliff path has no shade and no shop, so lunch comes along."
			)
		),
		'<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
		paragraph(run("Getting there"), "Heading1"),
		paragraph(run("The 08:12 train, then the number 4 bus to the harbour.")),
		'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
	].join("");
	const style = (id: string, name: string, size: number, after: number) =>
		`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="${after}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
	const space = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
	return office({
		"_rels/.rels": relations([["officeDocument", "word/document.xml"]]),
		"[Content_Types].xml": contentTypes("wordprocessingml", [
			["/word/document.xml", "document.main"],
			["/word/styles.xml", "styles"],
		]),
		"word/_rels/document.xml.rels": relations([
			["styles", "styles.xml"],
			["hyperlink", "https://example.com/tides", true],
		]),
		"word/document.xml": `<w:document xmlns:w="${space}" xmlns:r="${RELATIONSHIPS}"><w:body>${body}</w:body></w:document>`,
		"word/styles.xml": `<w:styles xmlns:w="${space}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", 52, 200)}${style("Heading1", "heading 1", 30, 120)}</w:styles>`,
	});
};

const slides = (): Buffer => {
	const main = "http://schemas.openxmlformats.org/presentationml/2006/main";
	const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
	const spaces = `xmlns:a="${drawing}" xmlns:r="${RELATIONSHIPS}" xmlns:p="${main}"`;
	const group =
		'<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
	const fill = (color: string) =>
		`<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
	const shape = (
		id: number,
		[x, y, width, height]: [number, number, number, number],
		{
			back,
			color = "1B2B34",
			lines = [],
			size = 2000,
		}: { back?: string; color?: string; lines?: string[]; size?: number }
	) =>
		`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="${back ? "roundRect" : "rect"}"><a:avLst/></a:prstGeom>${back ? fill(back) : "<a:noFill/>"}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr anchor="${back ? "ctr" : "t"}"/><a:lstStyle/>${(lines.length > 0 ? lines : [""]).map((line) => `<a:p><a:pPr algn="${back ? "ctr" : "l"}"/><a:r><a:rPr lang="en" sz="${size}">${fill(color)}</a:rPr><a:t>${line}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
	const slide = (background: string, shapes: string[]) =>
		`<p:sld ${spaces}><p:cSld><p:bg><p:bgPr>${fill(background)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${group}${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
	const all = [
		slide("0F3D4C", [
			shape(2, [900_000, 2_300_000, 10_000_000, 1_200_000], {
				color: "FFFFFF",
				lines: ["A weekend on the coast"],
				size: 5400,
			}),
			shape(3, [900_000, 3_600_000, 10_000_000, 700_000], {
				color: "A9D3DC",
				lines: ["Three walks, two nights, one lighthouse"],
				size: 2400,
			}),
		]),
		slide("FFFFFF", [
			shape(2, [900_000, 700_000, 10_000_000, 900_000], {
				lines: ["The three walks"],
				size: 3600,
			}),
			...["Harbour, 6 km", "Cliff path, 14 km", "Old town, 4 km"].map(
				(line, index) =>
					shape(
						3 + index,
						[900_000 + index * 3_550_000, 2_300_000, 3_250_000, 2_600_000],
						{
							back: ["D8ECEF", "F6E3C5", "E4E0F3"][index],
							lines: [line],
							size: 2200,
						}
					)
			),
		]),
		slide("FFFFFF", [
			shape(2, [900_000, 700_000, 10_000_000, 900_000], {
				lines: ["What to bring"],
				size: 3600,
			}),
			shape(3, [900_000, 2_000_000, 10_000_000, 3_000_000], {
				lines: ["Worn-in boots", "A light rain jacket", "Two litres of water"],
				size: 2400,
			}),
		]),
	];
	const numbers = all.map((_, index) => index + 1);
	const outline = `<a:ln w="6350">${fill("808080")}</a:ln>`;
	const plain = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
	const font = (name: string) =>
		`<a:${name}><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:${name}>`;
	const colors = {
		accent1: "1F7A8C",
		accent2: "E0A458",
		accent3: "7D6CC4",
		accent4: "5B8E7D",
		accent5: "BC4B51",
		accent6: "8CB369",
		dk1: "1B2B34",
		dk2: "0F3D4C",
		folHlink: "7D6CC4",
		hlink: "1F5FBF",
		lt1: "FFFFFF",
		lt2: "EEF3F5",
	};
	const order =
		"dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink";
	const tree = `<p:cSld><p:spTree>${group}</p:spTree></p:cSld>`;
	return office({
		"_rels/.rels": relations([["officeDocument", "ppt/presentation.xml"]]),
		"[Content_Types].xml": contentTypes("presentationml", [
			["/ppt/presentation.xml", "presentation.main"],
			["/ppt/slideMasters/slideMaster1.xml", "slideMaster"],
			["/ppt/slideLayouts/slideLayout1.xml", "slideLayout"],
			...numbers.map((at): [string, string] => [
				`/ppt/slides/slide${at}.xml`,
				"slide",
			]),
			[
				"/ppt/theme/theme1.xml",
				"application/vnd.openxmlformats-officedocument.theme+xml",
			],
		]),
		"ppt/_rels/presentation.xml.rels": relations([
			["slideMaster", "slideMasters/slideMaster1.xml"],
			["theme", "theme/theme1.xml"],
			...numbers.map((at): [string, string] => [
				"slide",
				`slides/slide${at}.xml`,
			]),
		]),
		"ppt/presentation.xml": `<p:presentation ${spaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${numbers.map((at) => `<p:sldId id="${255 + at}" r:id="rId${2 + at}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
		"ppt/slideLayouts/_rels/slideLayout1.xml.rels": relations([
			["slideMaster", "../slideMasters/slideMaster1.xml"],
		]),
		"ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout ${spaces} type="blank">${tree}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
		"ppt/slideMasters/_rels/slideMaster1.xml.rels": relations([
			["slideLayout", "../slideLayouts/slideLayout1.xml"],
			["theme", "../theme/theme1.xml"],
		]),
		"ppt/slideMasters/slideMaster1.xml": `<p:sldMaster ${spaces}>${tree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
		"ppt/theme/theme1.xml": `<a:theme xmlns:a="${drawing}" name="Coast"><a:themeElements><a:clrScheme name="Coast">${order
			.split(" ")
			.map(
				(name) =>
					`<a:${name}><a:srgbClr val="${colors[name as keyof typeof colors]}"/></a:${name}>`
			)
			.join(
				""
			)}</a:clrScheme><a:fontScheme name="Coast">${font("majorFont")}${font("minorFont")}</a:fontScheme><a:fmtScheme name="Coast"><a:fillStyleLst>${plain.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${outline.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${plain.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
		...Object.fromEntries(
			all.flatMap((xml, index) => [
				[`ppt/slides/slide${index + 1}.xml`, xml],
				[
					`ppt/slides/_rels/slide${index + 1}.xml.rels`,
					relations([["slideLayout", "../slideLayouts/slideLayout1.xml"]]),
				],
			])
		),
	});
};

const excel = (): Buffer => {
	const { utils, write } = load("@e965/xlsx") as typeof import("@e965/xlsx");
	const book = utils.book_new();
	const items: [string, string, number, number][] = [
		["Train, two returns", "Travel", 2, 38.5],
		["Bus to the harbour", "Travel", 4, 2.4],
		["Guest house, sea view", "Stay", 2, 96],
		["Dinner at the Anchor", "Food", 2, 31.25],
		["Packed lunches", "Food", 6, 7.8],
		["Lighthouse tickets", "Out", 2, 9],
		["Paper map", "Out", 1, 12.99],
	];
	const costs = utils.aoa_to_sheet([
		["Item", "Kind", "How many", "Each", "Total"],
		...items.map(([item, kind, count, each]) => [
			item,
			kind,
			count,
			{ t: "n", v: each, z: "#,##0.00" },
			{ t: "n", v: count * each, z: "#,##0.00" },
		]),
		[],
		[
			"Total",
			"",
			"",
			"",
			{
				t: "n",
				v: items.reduce((sum, [, , count, each]) => sum + count * each, 0),
				z: "#,##0.00",
			},
		],
		["The guest house keeps the room until noon on Sunday, so bags can stay."],
	]);
	costs["!cols"] = [{ wch: 26 }, { wch: 12 }, { wch: 12 }, {}, {}];
	utils.book_append_sheet(book, costs, "Costs");
	const days = Array.from({ length: 2000 }, (_, index) => [
		index + 1,
		{ t: "d", v: new Date(Date.UTC(2026, 0, 1 + index)), z: "yyyy-mm-dd" },
		Math.round(1000 + 900 * Math.sin(index / 9)),
	]);
	utils.book_append_sheet(
		book,
		utils.aoa_to_sheet([["Day", "Date", "Steps"], ...days]),
		"Steps"
	);
	return Buffer.from(write(book, { bookType: "xlsx", type: "buffer" }));
};

/** Six seconds of a quiet tone. */
const sound = (): Buffer => {
	const rate = 8000;
	const samples = rate * 6;
	const data = Buffer.alloc(44 + samples * 2);
	data.write("RIFF", 0);
	data.writeUInt32LE(36 + samples * 2, 4);
	data.write("WAVEfmt ", 8);
	data.writeUInt32LE(16, 16);
	data.writeUInt16LE(1, 20);
	data.writeUInt16LE(1, 22);
	data.writeUInt32LE(rate, 24);
	data.writeUInt32LE(rate * 2, 28);
	data.writeUInt16LE(2, 32);
	data.writeUInt16LE(16, 34);
	data.write("data", 36);
	data.writeUInt32LE(samples * 2, 40);
	for (let index = 0; index < samples; index += 1) {
		data.writeInt16LE(
			Math.round(3000 * Math.sin((index * 2 * Math.PI * 220) / rate)),
			44 + index * 2
		);
	}
	return data;
};

const GUIDE = `<!doctype html><style>
	body { font: 15px/1.6 Arial, sans-serif; color: #1b2b34; margin: 0; }
	section { break-after: page; } h1 { font-size: 34px; margin: 0 0 8px; } h2 { font-size: 20px; margin: 28px 0 6px; }
	.band { height: 190px; border-radius: 14px; margin: 18px 0 22px; background: linear-gradient(180deg, #bfe0e8 0 45%, #2f7f93 45% 72%, #e9d6ac 72%); }
	.two { columns: 2; column-gap: 28px; } .two p { margin: 0 0 14px; } a { color: #1f5fbf; }
</style>${[
	["Harbour walk", "The path starts at the fish market and follows the wall."],
	["Cliff path", "Fourteen kilometres with the sea on the left all day."],
	["Old town", "Narrow streets, two bakeries and a small museum."],
]
	.map(
		([title, lead]) =>
			`<section><h1>${title}</h1><p>${lead}</p><div class="band"></div><div class="two">${"<p>Leave before nine to have the steps to yourself. The café by the slipway opens at ten and closes when the last boat is in. Dogs are welcome on the beach from October to April.</p>".repeat(4)}</div><h2>Tides</h2><p>Check the <a href="https://example.com/tides">tide times</a> first.</p></section>`
	)
	.join("")}`;

const VIEW = `<!doctype html><style>body{margin:0;width:1600px;height:1000px;background:
	radial-gradient(circle at 72% 26%, #fff3d6 0 60px, transparent 64px),
	linear-gradient(180deg, #f3c6a5 0, #f7dcc0 46%, #3c7f90 46%, #1f5566 74%, #d9c196 74%, #c9ad7c)}</style>`;

/** Two seconds of a boat crossing, as the browser's own recorder makes it. */
const film = (page: Page): Promise<string> =>
	page.evaluate(async () => {
		const canvas = document.createElement("canvas");
		canvas.width = 960;
		canvas.height = 540;
		const context = canvas.getContext("2d") as CanvasRenderingContext2D;
		const recorder = new MediaRecorder(canvas.captureStream(25), {
			mimeType: "video/webm",
		});
		const parts: Blob[] = [];
		recorder.ondataavailable = (event) => parts.push(event.data);
		const ended = new Promise((resolve) => {
			recorder.onstop = resolve;
		});
		recorder.start();
		for (let frame = 0; frame < 50; frame += 1) {
			context.fillStyle = "#f3c6a5";
			context.fillRect(0, 0, 960, 540);
			context.fillStyle = "#2f7f93";
			context.fillRect(0, 300, 960, 240);
			context.fillStyle = "#ffffff";
			context.fillRect(200 + frame * 6, 270, 120, 34);
			context.fillRect(250 + frame * 6, 190, 8, 80);
			// biome-ignore lint/performance/noAwaitInLoops: one frame at a time
			await new Promise((resolve) => setTimeout(resolve, 40));
		}
		recorder.stop();
		await ended;
		const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
		return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
	});

const build = async (page: Page): Promise<Record<string, string>> => {
	const studio = await page.context().newPage();
	await studio.setContent(GUIDE);
	const pdf = await studio.pdf({
		format: "A4",
		margin: { bottom: "18mm", left: "18mm", right: "18mm", top: "18mm" },
		printBackground: true,
	});
	await studio.setViewportSize({ height: 1000, width: 1600 });
	await studio.setContent(VIEW);
	const picture = await studio.screenshot({ scale: "css" });
	const video = Buffer.from(await film(studio), "latin1");
	await studio.close();
	const files: Record<string, Buffer> = {
		"Budget.xlsx": excel(),
		"Coast guide.pdf": pdf,
		"Coast talk.pptx": slides(),
		"Crossing.webm": video,
		"Harbour.png": picture,
		"Old letter.doc": Buffer.from("not read by Ground"),
		"Packing list.csv": Buffer.from(
			"Item,Count,Code\nBoots,1,007\nSocks,4,012\nRain jacket,1,020\n"
		),
		"Read me.txt": Buffer.from(
			"Keys are with the neighbour.\n\nThe heating takes an hour.\n"
		),
		"Tide bell.wav": sound(),
		"Torn.pdf": Buffer.from("not a PDF"),
		"Walking weekend.docx": word(),
	};
	return Object.fromEntries(
		Object.entries(files).map(([name, data]) => [name, data.toString("base64")])
	);
};

let made: Promise<Record<string, string>> | null = null;

/** Every sample by its name, in base64. Made once per run. */
export const sampleFiles = (page: Page): Promise<Record<string, string>> => {
	made ??= build(page);
	return made;
};
