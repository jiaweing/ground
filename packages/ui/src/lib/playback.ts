/** The speeds of the video player, in the order its button goes through them. */
const SPEEDS = [1, 1.25, 1.5, 2, 0.5, 0.75];

/** The speed after `rate`; back to the first after the last. */
export const nextSpeed = (rate: number): number =>
	SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length] ?? 1;

const two = (value: number): string => String(value).padStart(2, "0");

/** A time in a video: `0:07`, `12:40`, `1:02:03`. */
export const playTime = (seconds: number): string => {
	const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
	const hours = Math.floor(whole / 3600);
	const minutes = Math.floor((whole % 3600) / 60);
	return hours > 0
		? `${hours}:${two(minutes)}:${two(whole % 60)}`
		: `${minutes}:${two(whole % 60)}`;
};
