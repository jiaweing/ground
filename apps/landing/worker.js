/**
 * Ground's landing page (apps/landing). The page and its files come straight
 * from ./public, without this worker, so they stay up and answer at once even
 * when the account is out of free worker requests. The worker runs for:
 * - `/download/<file>`: sends the visitor to that file of the latest release.
 * - `/release.json`: the latest version, its date and file sizes, for the page
 *   to show when it was deployed before that release.
 * - paths with no file on the old ground.j14.workers.dev address: a 301 to the
 *   same path on ground.jiaweing.com (the pages redirect themselves).
 * The latest release comes from the GitHub API, cached for ten minutes, with
 * the updater's latest.json as a fallback when the API is out of requests.
 */

const REPO = "jiaweing/ground";
const RELEASES = `https://github.com/${REPO}/releases`;
const HOME = "https://ground.jiaweing.com";
const CACHE_SECONDS = 600;
const LEADING_V = /^v/;
const TRAILING_SLASH = /\/$/;

/** The files a visitor can ask for, by the name in `/download/<name>`. */
const FILES = {
	android: { label: "Android", match: /_android\.apk$/ },
	"cli-linux-arm64": {
		label: "CLI for Linux (ARM)",
		match: /^ground-linux-arm64$/,
	},
	"cli-linux-x64": { label: "CLI for Linux", match: /^ground-linux-x64$/ },
	"cli-macos-arm64": {
		label: "CLI for macOS (Apple silicon)",
		match: /^ground-macos-arm64$/,
	},
	"cli-macos-x64": {
		label: "CLI for macOS (Intel)",
		match: /^ground-macos-x64$/,
	},
	"cli-windows": {
		label: "CLI for Windows",
		match: /^ground-windows-x64\.exe$/,
	},
	linux: { label: "Linux", match: /_amd64\.AppImage$/ },
	"linux-deb": { label: "Linux (.deb)", match: /_amd64\.deb$/ },
	"linux-rpm": { label: "Linux (.rpm)", match: /\.x86_64\.rpm$/ },
	macos: { label: "macOS", match: /_universal\.dmg$/ },
	windows: { label: "Windows", match: /_x64-setup\.exe$/ },
	"windows-msi": { label: "Windows (.msi)", match: /_x64_en-US\.msi$/ },
};

/** The file names of a release, for when only the version is known. Also in public/app.js. */
const NAMES = {
	android: (v) => `Ground_${v}_android.apk`,
	"cli-linux-arm64": () => "ground-linux-arm64",
	"cli-linux-x64": () => "ground-linux-x64",
	"cli-macos-arm64": () => "ground-macos-arm64",
	"cli-macos-x64": () => "ground-macos-x64",
	"cli-windows": () => "ground-windows-x64.exe",
	linux: (v) => `Ground_${v}_amd64.AppImage`,
	"linux-deb": (v) => `Ground_${v}_amd64.deb`,
	"linux-rpm": (v) => `Ground-${v}-1.x86_64.rpm`,
	macos: (v) => `Ground_${v}_universal.dmg`,
	windows: (v) => `Ground_${v}_x64-setup.exe`,
	"windows-msi": (v) => `Ground_${v}_x64_en-US.msi`,
};

const fetchJson = async (url) => {
	const response = await fetch(url, {
		cf: { cacheEverything: true, cacheTtl: CACHE_SECONDS },
		headers: {
			accept: "application/vnd.github+json",
			"user-agent": "ground-landing",
		},
	});
	if (!response.ok) {
		throw new Error(`${url}: ${response.status}`);
	}
	return response.json();
};

/** `{ version, date, files: { name: { url, size } } }` for the latest release. */
async function latestRelease() {
	try {
		const release = await fetchJson(
			`https://api.github.com/repos/${REPO}/releases/latest`
		);
		const files = {};
		for (const [name, { match }] of Object.entries(FILES)) {
			const asset = release.assets.find((item) => match.test(item.name));
			if (asset) {
				files[name] = { size: asset.size, url: asset.browser_download_url };
			}
		}
		return {
			date: release.published_at,
			files,
			version: release.tag_name.replace(LEADING_V, ""),
		};
	} catch {
		const latest = await fetchJson(`${RELEASES}/latest/download/latest.json`);
		const files = {};
		for (const [name, fileName] of Object.entries(NAMES)) {
			files[name] = {
				size: null,
				url: `${RELEASES}/download/v${latest.version}/${fileName(latest.version)}`,
			};
		}
		return { date: latest.pub_date, files, version: latest.version };
	}
}

const megabytes = (bytes) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** What the page shows of a release: version, date and the size of each file. */
function releaseJson({ date, files, version }) {
	const sizes = {};
	for (const [name, { size }] of Object.entries(files)) {
		if (size) {
			sizes[name] = megabytes(size);
		}
	}
	return Response.json(
		{ date, sizes, version },
		{ headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` } }
	);
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		// The old workers.dev address sends every path to the domain (#43).
		if (url.hostname.endsWith(".workers.dev")) {
			return Response.redirect(`${HOME}${url.pathname}${url.search}`, 301);
		}
		if (url.pathname.startsWith("/download/")) {
			const name = url.pathname
				.slice("/download/".length)
				.replace(TRAILING_SLASH, "");
			if (!(name in FILES)) {
				const page = await env.ASSETS.fetch(
					new Request(new URL("/404", url), request)
				);
				return new Response(page.body, { headers: page.headers, status: 404 });
			}
			try {
				const release = await latestRelease();
				const file = release.files[name];
				return Response.redirect(file ? file.url : `${RELEASES}/latest`, 302);
			} catch {
				return Response.redirect(`${RELEASES}/latest`, 302);
			}
		}
		if (url.pathname === "/release.json") {
			try {
				return releaseJson(await latestRelease());
			} catch {
				return new Response(null, { status: 502 });
			}
		}
		return env.ASSETS.fetch(request);
	},
};
