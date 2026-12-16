/** Runs at most `max` of the jobs given to it at once; the rest wait their turn. */
export const limited = (max: number) => {
	const waiting: (() => void)[] = [];
	let running = 0;
	return async <T>(job: () => Promise<T>): Promise<T> => {
		if (running < max) {
			running += 1;
		} else {
			await new Promise<void>((start) => waiting.push(start));
		}
		try {
			return await job();
		} finally {
			const next = waiting.shift();
			if (next) {
				next();
			} else {
				running -= 1;
			}
		}
	};
};
