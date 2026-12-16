const ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const ID_RANDOM_LENGTH = 12;
const TIME_LENGTH = 9;
/** The low 6 bits of a byte, 0 to 63; values past the alphabet are drawn again. */
const SIX_BITS = 0b11_1111;

/**
 * A page, property, option or view id: base36 time prefix plus random
 * suffix, so ids sort roughly by creation and never collide across devices.
 * Every character of the suffix is equally likely.
 */
export const newId = (): string => {
	const time = Date.now().toString(36).padStart(TIME_LENGTH, "0");
	let random = "";
	while (random.length < ID_RANDOM_LENGTH) {
		const bytes = crypto.getRandomValues(new Uint8Array(ID_RANDOM_LENGTH));
		for (const byte of bytes) {
			// biome-ignore lint/suspicious/noBitwiseOperators: a mask keeps every value equally likely
			const index = byte & SIX_BITS;
			if (index < ID_ALPHABET.length && random.length < ID_RANDOM_LENGTH) {
				random += ID_ALPHABET[index];
			}
		}
	}
	return `${time}${random}`;
};

const ID_PATTERN = /^[0-9a-z_-]{4,64}$/i;

/** Ids from files are user-editable, so accept only a safe charset. */
export const isValidId = (value: unknown): value is string =>
	typeof value === "string" && ID_PATTERN.test(value);
