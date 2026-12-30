import { baseFileText } from "@ground/core/files/base-file";
import type { JsonValue } from "@ground/core/files/front-matter";
import { baseFilePathOf, OWN_BASE } from "@ground/core/files/paths";
import { databaseSchemaSchema } from "@ground/core/model/database";
import { viewsOf } from "@ground/core/model/view";
import { fileAt, type Workspace, writeText } from "@/lib/workspace";

/**
 * Keeps the `.base` file beside a database note as the note says
 * (docs/format.md, `.base` file); `database` is the note's key of that name.
 * One that Ground did not write, or that was changed in Obsidian, is the
 * user's own and stays as it is. `make` also writes the file when there is
 * none.
 */
export const syncBaseFile = async (
	workspace: Workspace,
	notePath: string,
	database: JsonValue,
	make: boolean
): Promise<void> => {
	const schema = databaseSchemaSchema.safeParse(database);
	if (!schema.success) {
		return;
	}
	const path = baseFilePathOf(notePath);
	const now = await fileAt(workspace.root, path)
		.then((handle) => handle.getFile())
		.then((file) => file.text())
		.catch(() => null);
	if (now === null ? !make : !now.startsWith(OWN_BASE)) {
		return;
	}
	const next = baseFileText(notePath, schema.data, viewsOf(database));
	if (next !== now) {
		await writeText(workspace.root, path, next);
	}
};
