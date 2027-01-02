/** What a plugin asks for in its manifest, and how the user reads it. */
export interface Permissions {
	/** Ask the user's AI model. */
	ai: boolean;
	/** Hosts it can connect to, as in `api.example.com`. */
	network: string[];
	/** Read pages. */
	read: boolean;
	/** Change pages and make new ones. */
	write: boolean;
}

export const NO_PERMISSIONS: Permissions = {
	ai: false,
	network: [],
	read: false,
	write: false,
};

const HOST_LENGTH = 253;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A last part that starts with a digit makes the whole an IP address. */
const TOP_LABEL = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/**
 * Names that stay on this computer or its network. `localhost` also has the
 * desktop app's own addresses, as in `ipc.localhost`.
 */
const LOCAL_NAMES = new Set([
	"arpa",
	"corp",
	"home",
	"internal",
	"intranet",
	"invalid",
	"lan",
	"local",
	"localdomain",
	"localhost",
	"private",
	"test",
]);

/**
 * Whether a plugin may ask for this host: a full public name in lower case.
 * Not an IP address, a local name, a port or a pattern.
 */
export const isPublicHost = (host: string): boolean => {
	const labels = host.split(".");
	const top = labels.at(-1) ?? "";
	return (
		host.length <= HOST_LENGTH &&
		labels.length > 1 &&
		labels.every((label) => LABEL.test(label)) &&
		TOP_LABEL.test(top) &&
		!LOCAL_NAMES.has(top)
	);
};

/** The address to fetch, or an error that says why it is not allowed. */
export const allowedAddress = (
	address: string,
	hosts: readonly string[]
): URL => {
	const url = URL.canParse(address) ? new URL(address) : null;
	if (url?.protocol !== "https:") {
		throw new Error("Only full https addresses can be fetched.");
	}
	if (url.username !== "" || url.password !== "" || url.port !== "") {
		throw new Error("The address cannot have a user name or a port.");
	}
	if (!(isPublicHost(url.hostname) && hosts.includes(url.hostname))) {
		throw new Error(
			`This plugin has no permission to connect to ${url.hostname}.`
		);
	}
	return url;
};

/** One line for each thing the plugin asks for, in plain words. */
export const permissionLines = (permissions: Permissions): string[] => [
	...(permissions.read ? ["Read your pages"] : []),
	...(permissions.write ? ["Change your pages"] : []),
	...permissions.network.map((host) => `Connect to ${host}`),
	...(permissions.ai ? ["Use your AI model"] : []),
];

/** Whether `next` asks for nothing that `agreed` did not have. */
export const asksNoMore = (next: Permissions, agreed: Permissions): boolean =>
	(agreed.ai || !next.ai) &&
	(agreed.read || !next.read) &&
	(agreed.write || !next.write) &&
	next.network.every((host) => agreed.network.includes(host));
