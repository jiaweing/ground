/**
 * Rejects with `message` when `promise` takes longer than `ms`; clears its timer either way.
 * `onLate` gets a value that arrives after the timeout, so a late connection can be closed.
 */
export const withTimeout = async <T>(
	promise: Promise<T>,
	ms: number,
	message: string,
	onLate?: (value: T) => void
): Promise<T> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			if (onLate) {
				promise.then(onLate, () => undefined);
			}
			reject(new Error(message));
		}, ms);
	});
	try {
		return await Promise.race([promise, timeout]);
	} finally {
		clearTimeout(timer);
	}
};

/** A sleep that `wake()` ends early; used for reconnect backoff. */
export class Alarm {
	#wake: (() => void) | null = null;

	sleep(ms: number): Promise<void> {
		return new Promise<void>((resolve) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const done = () => {
				clearTimeout(timer);
				this.#wake = null;
				resolve();
			};
			timer = setTimeout(done, ms);
			this.#wake = done;
		});
	}

	wake(): void {
		this.#wake?.();
	}
}

/** Runs at most `limit` tasks at once, in the order they were queued. */
export class Limiter {
	readonly #limit: number;
	#running = 0;
	readonly #queue: (() => void)[] = [];

	constructor(limit: number) {
		this.#limit = limit;
	}

	async run<T>(task: () => Promise<T>): Promise<T> {
		if (this.#running >= this.#limit) {
			// The finishing task hands its slot straight to this one, so the count never overshoots.
			await new Promise<void>((resolve) => this.#queue.push(resolve));
		} else {
			this.#running += 1;
		}
		try {
			return await task();
		} finally {
			const next = this.#queue.shift();
			if (next) {
				next();
			} else {
				this.#running -= 1;
			}
		}
	}
}
