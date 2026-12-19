/**
 * The web app's Worker (apps/web). Static files come from ./out (`next build`
 * with output: "export"). On the old ground-app.j14.workers.dev address it
 * sends a 301 to the same path on app.ground.jiaweing.com (#43).
 */

const HOME = "https://app.ground.jiaweing.com";

export default {
	fetch(request, env) {
		const url = new URL(request.url);
		if (url.hostname.endsWith(".workers.dev")) {
			return Response.redirect(`${HOME}${url.pathname}${url.search}`, 301);
		}
		return env.ASSETS.fetch(request);
	},
};
