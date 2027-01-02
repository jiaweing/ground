/**
 * Something other than the app itself changed files of the open folder while the
 * window is in front, as sync does: what shows them reads them again.
 */

const listeners = new Set<() => void>();

export const onFolderChange = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const folderChanged = () => {
	for (const listener of listeners) {
		listener();
	}
};
