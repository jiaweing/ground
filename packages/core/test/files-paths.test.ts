import { describe, expect, test } from "bun:test";
import {
	attachmentPath,
	baseFilePathOf,
	basename,
	childNotePath,
	childrenDirOf,
	dirname,
	isAttachmentPath,
	isBasePath,
	isIgnoredPath,
	isInTrash,
	isNotePath,
	isWithin,
	joinPath,
	notePathIn,
	notePathOf,
	parentNotePathOf,
	rebase,
	relativePath,
	resolvePath,
	stemOf,
	toPosix,
	trashPathOf,
	untrashPath,
	workspacePath,
} from "../src/files/paths";

describe("page paths", () => {
	test("puts top-level pages at the root", () => {
		expect(childNotePath(null, "Inbox")).toBe("Inbox.md");
		expect(notePathOf(["Inbox"])).toBe("Inbox.md");
	});

	test("puts children in the folder named after the parent", () => {
		expect(childrenDirOf("Projects.md")).toBe("Projects");
		expect(childNotePath("Projects.md", "Launch plan")).toBe(
			"Projects/Launch plan.md"
		);
		expect(notePathOf(["Projects", "Launch plan", "Tasks"])).toBe(
			"Projects/Launch plan/Tasks.md"
		);
		expect(notePathIn("Projects/Launch plan", "Tasks")).toBe(
			"Projects/Launch plan/Tasks.md"
		);
	});

	test("finds the parent note of a nested page", () => {
		expect(parentNotePathOf("Projects/Launch plan/Tasks.md")).toBe(
			"Projects/Launch plan.md"
		);
		expect(parentNotePathOf("Inbox.md")).toBeNull();
	});

	test("reads stems and names", () => {
		expect(stemOf("Projects/Launch plan.md")).toBe("Launch plan");
		expect(stemOf("Projects/Launch plan.MD")).toBe("Launch plan");
		expect(stemOf("attachments/cover.png")).toBe("cover.png");
		expect(basename("a/b/c.md")).toBe("c.md");
		expect(dirname("a/b/c.md")).toBe("a/b");
		expect(dirname("c.md")).toBe("");
		expect(joinPath("", "c.md")).toBe("c.md");
	});

	test("classifies files", () => {
		expect(isNotePath("Notes.md")).toBe(true);
		expect(isBasePath("Reading list.base")).toBe(true);
		expect(isAttachmentPath("attachments/cover.png")).toBe(true);
		expect(isAttachmentPath("Notes.md")).toBe(false);
		expect(baseFilePathOf("Reading list.md")).toBe("Reading list.base");
	});

	test("puts attachments in the attachments folder", () => {
		expect(attachmentPath("cover 1.png")).toBe("attachments/cover 1.png");
	});
});

describe("trash and ignored paths", () => {
	test("moves paths into and out of the trash", () => {
		expect(trashPathOf("Projects/Old.md")).toBe(".trash/Projects/Old.md");
		expect(isInTrash(".trash/Projects/Old.md")).toBe(true);
		expect(isInTrash(".trashy/Old.md")).toBe(false);
		expect(untrashPath(".trash/Projects/Old.md")).toBe("Projects/Old.md");
		expect(untrashPath("Projects/Old.md")).toBe("Projects/Old.md");
	});

	test("ignores app folders and dot folders", () => {
		expect(isIgnoredPath(".obsidian/app.json")).toBe(true);
		expect(isIgnoredPath(".ground/index.db")).toBe(true);
		expect(isIgnoredPath("a/node_modules/x.md")).toBe(true);
		expect(isIgnoredPath("a/.hidden/x.md")).toBe(true);
		expect(isIgnoredPath(".trash/x.md")).toBe(true);
		expect(isIgnoredPath(".trash/x.md", true)).toBe(false);
		expect(isIgnoredPath("Projects/x.md")).toBe(false);
	});

	test("rebases paths under a moved folder", () => {
		expect(isWithin("Projects/a.md", "Projects")).toBe(true);
		expect(isWithin("Projects2/a.md", "Projects")).toBe(false);
		expect(rebase("Projects/a.md", "Projects", "Archive/Projects")).toBe(
			"Archive/Projects/a.md"
		);
		expect(rebase("Projects", "Projects", "Archive")).toBe("Archive");
	});
});

describe("workspacePath", () => {
	test("normalizes separators and dot segments", () => {
		expect(toPosix("a\\b\\c.png")).toBe("a/b/c.png");
		expect(workspacePath("attachments\\cover.png")).toBe(
			"attachments/cover.png"
		);
		expect(workspacePath("./attachments//cover.png")).toBe(
			"attachments/cover.png"
		);
	});

	test("refuses paths that leave the workspace", () => {
		expect(workspacePath("../secret.png")).toBeNull();
		expect(workspacePath("attachments/../../secret.png")).toBeNull();
		expect(workspacePath("/etc/passwd")).toBeNull();
		expect(workspacePath("\\\\server\\share\\a.png")).toBeNull();
		expect(workspacePath("C:\\Users\\a.png")).toBeNull();
		expect(workspacePath("c:a.png")).toBeNull();
		expect(workspacePath("")).toBeNull();
		expect(workspacePath(" ./ ")).toBeNull();
	});

	test("refuses segments Windows would trim into `..`", () => {
		expect(workspacePath(".. /secret.png")).toBeNull();
		expect(workspacePath(".../secret.png")).toBeNull();
		expect(workspacePath("attachments/.. /.. /secret.png")).toBeNull();
		expect(workspacePath("attachments/. ./x.png")).toBeNull();
		expect(workspacePath("attachments/cover.png.")).toBeNull();
		expect(workspacePath("attachments /cover.png")).toBeNull();
		expect(workspacePath("attachments/cover.png ")).toBe(
			"attachments/cover.png"
		);
	});

	test("refuses URLs and other values with a scheme", () => {
		expect(workspacePath("javascript:x")).toBeNull();
		expect(workspacePath("https://h/a.png")).toBeNull();
		expect(workspacePath("HTTP://h/a.png")).toBeNull();
		expect(workspacePath("data:image/png;base64,AAAA")).toBeNull();
		expect(workspacePath("file:///etc/passwd")).toBeNull();
		expect(workspacePath("attachments/a.png:stream")).toBeNull();
	});
});

describe("links between pages", () => {
	test("resolves a link from the folder of the page it is in", () => {
		expect(resolvePath("Ideas", "Plan.md")).toBe("Ideas/Plan.md");
		expect(resolvePath("Ideas", "../Inbox.md")).toBe("Inbox.md");
		expect(resolvePath("", "./Inbox.md")).toBe("Inbox.md");
		expect(resolvePath("Ideas/Deep", "/Inbox.md")).toBe("Inbox.md");
		expect(resolvePath("", "../../Inbox.md")).toBe("Inbox.md");
	});

	test("writes the shortest link from a folder to a page", () => {
		expect(relativePath("", "Inbox.md")).toBe("Inbox.md");
		expect(relativePath("Ideas", "Ideas/Plan.md")).toBe("Plan.md");
		expect(relativePath("Ideas", "Inbox.md")).toBe("../Inbox.md");
		expect(relativePath("Ideas/Deep", "Ideas/Plan/Step.md")).toBe(
			"../Plan/Step.md"
		);
		expect(relativePath("Ideas", "Ideas.md")).toBe("../Ideas.md");
	});

	test("a written link leads back to the page", () => {
		for (const [dir, path] of [
			["", "A/B/C.md"],
			["A/B", "C.md"],
			["A/B", "A/D/E.md"],
			["A", "A/B.md"],
		] as const) {
			expect(resolvePath(dir, relativePath(dir, path))).toBe(path);
		}
	});
});
