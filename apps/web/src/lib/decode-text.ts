/** The text of a plain file: UTF-8, else the Windows encoding Excel saves a CSV in. */
export const decodeText = (bytes: Uint8Array): string => {
	if (bytes[0] === 0xff && bytes[1] === 0xfe) {
		return new TextDecoder("utf-16le").decode(bytes);
	}
	try {
		// `stream` forgives a character cut in half at the end.
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
			stream: true,
		});
	} catch {
		return new TextDecoder("windows-1252").decode(bytes);
	}
};
