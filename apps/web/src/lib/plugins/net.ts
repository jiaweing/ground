import type { FetchOptions, FetchReply } from "@ground/plugin-api/api";
import { REPLY_LIMIT, REQUEST_MS } from "@ground/plugin-api/limits";
import { allowedAddress } from "@ground/plugin-api/permissions";

/**
 * The one way out to the network for a plugin. The plugin's own frame cannot
 * connect anywhere, so the app fetches for it, without the user's cookies, and
 * only from the hosts the user said yes to. A redirect could lead to another
 * host, so it is an error.
 */

const readBody = async (response: Response): Promise<string> => {
	const reader = response.body?.getReader();
	if (!reader) {
		return "";
	}
	const decoder = new TextDecoder();
	let text = "";
	let size = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: one piece comes after the other
		const { done, value } = await reader.read();
		if (done) {
			return text + decoder.decode();
		}
		size += value.byteLength;
		if (size > REPLY_LIMIT) {
			await reader.cancel();
			throw new Error("The reply is larger than 10 MB.");
		}
		text += decoder.decode(value, { stream: true });
	}
};

export const fetchForPlugin = async (
	{
		address,
		body,
		headers,
		method = "GET",
	}: FetchOptions & { address: string },
	hosts: readonly string[],
	stopped: AbortSignal
): Promise<FetchReply> => {
	const url = allowedAddress(address, hosts);
	const response = await fetch(url, {
		body,
		cache: "no-store",
		credentials: "omit",
		headers,
		method,
		mode: "cors",
		redirect: "error",
		referrerPolicy: "no-referrer",
		signal: AbortSignal.any([stopped, AbortSignal.timeout(REQUEST_MS)]),
	}).catch((cause) => {
		throw new Error(
			`Could not fetch from ${url.hostname}. It may be offline, redirect, or not allow requests from apps.`,
			{ cause }
		);
	});
	return {
		headers: Object.fromEntries(response.headers),
		ok: response.ok,
		status: response.status,
		text: await readBody(response),
	};
};
