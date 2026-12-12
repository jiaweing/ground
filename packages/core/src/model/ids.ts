const ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const ID_RANDOM_LENGTH = 12;
const TIME_LENGTH = 9;

/**
 * A page, property, option or view id: base36 time prefix plus random
 * suffix, so ids sort roughly by creation and never collide across devices.
 */
export const newId = (): string => {
	const time = Date.now().toString(36).padStart(TIME_LENGTH, "0");
	const bytes = crypto.getRandomValues(new Uint8Array(ID_RANDOM_LENGTH));
	let random = "";
	for (const byte of bytes) {
		random += ID_ALPHABET[byte % ID_ALPHABET.length];
	}
	return `${time}${random}`;
};

const ID_PATTERN = /^[0-9a-z_-]{4,64}$/i;

/** Ids from files are user-editable, so accept only a safe charset. */
export const isValidId = (value: unknown): value is string =>
	typeof value === "string" && ID_PATTERN.test(value);
