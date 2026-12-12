import { env } from "@huggingface/transformers";

/**
 * Model files come from Hugging Face. It refuses downloads that carry a
 * workers.dev referrer, so they are fetched without one. Call once per worker.
 */
export const setUpModelDownloads = (): void => {
	env.allowLocalModels = false;
	const send = fetch.bind(globalThis);
	env.fetch = (input: string | URL, init?: RequestInit) =>
		send(input, { ...init, referrerPolicy: "no-referrer" });
};
