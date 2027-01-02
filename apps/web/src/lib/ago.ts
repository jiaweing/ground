const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;

const WORDS = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

/** A moment in the past for the middle of a sentence: "2 hours ago", "yesterday", then its date. */
export const ago = (time: number, now: number): string => {
	const gone = Math.max(0, now - time);
	if (gone < MINUTE) {
		return "just now";
	}
	if (gone < HOUR) {
		return WORDS.format(-Math.floor(gone / MINUTE), "minute");
	}
	if (gone < DAY) {
		return WORDS.format(-Math.floor(gone / HOUR), "hour");
	}
	return gone < MONTH
		? WORDS.format(-Math.floor(gone / DAY), "day")
		: `on ${DATE.format(time)}`;
};

/** Time left as a clock shows it: "9:41". */
export const timeLeft = (until: number, now: number): string => {
	const seconds = Math.max(0, Math.ceil((until - now) / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
