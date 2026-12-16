// The Worker `ground-docs-forward` in the A Major Cloudflare account, on
// docs-ground.amajor.ai. The docs files live on the Worker `ground-docs`
// (wrangler.jsonc) in another account, and a Worker can only take a custom
// domain from a zone in its own account, so this one forwards every request.
// Deployed by hand through the Cloudflare API; see docs/deploy-docs.md.
const ORIGIN = "https://ground-docs.j14.workers.dev";

export default {
	async fetch(request) {
		const url = new URL(request.url);
		const upstream = await fetch(new URL(url.pathname + url.search, ORIGIN), {
			headers: request.headers,
			method: request.method,
			redirect: "manual",
		});

		const response = new Response(upstream.body, upstream);
		// Only the workers.dev copy stays out of search results.
		response.headers.delete("x-robots-tag");
		const location = response.headers.get("location");
		if (location) {
			// Compare whole origins: a prefix check would also match ORIGIN + ".other.host".
			const target = new URL(location, url);
			if (target.origin === ORIGIN) {
				response.headers.set(
					"location",
					url.origin + target.pathname + target.search + target.hash
				);
			}
		}
		return response;
	},
};
