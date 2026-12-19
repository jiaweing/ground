/**
 * Ground's landing page (apps/landing). Static files come from ./public; this
 * worker runs first for every request:
 * - On the old ground.j14.workers.dev address it sends a 301 to the same path
 *   on ground.jiaweing.com.
 * - `/download/<file>` sends the visitor to that file of the latest release.
 * - `/` fills in the latest version, its date and file sizes, and puts the
 *   visitor's own platform on the main download button.
 * The latest release comes from the GitHub API, cached for ten minutes, with
 * the updater's latest.json as a fallback when the API is out of requests.
 */

const REPO = "jiaweing/ground";
const RELEASES = `https://github.com/${REPO}/releases`;
const HOME = "https://ground.jiaweing.com";
const WEB_APP = "https://app.ground.jiaweing.com/";
const CACHE_SECONDS = 600;
const LEADING_V = /^v/;
const TRAILING_SLASH = /\/$/;
const ANDROID = /Android/i;
const APPLE_MOBILE = /iPhone|iPad|iPod/i;
const WINDOWS = /Windows/i;
const MAC = /Macintosh|Mac OS X/i;
const LINUX = /Linux|X11|CrOS/i;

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

/** The file names of a release, for when only the version is known. */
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

/** The main button for each platform. */
const PRIMARY = {
	android: { href: "/download/android", note: "for Android", size: "android" },
	ios: { href: WEB_APP, note: "on iPhone and iPad", size: null },
	linux: { href: "/download/linux", note: "for Linux", size: "linux" },
	macos: { href: "/download/macos", note: "for macOS", size: "macos" },
	windows: { href: "/download/windows", note: "for Windows", size: "windows" },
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

/** The visitor's platform, from the client hint or the user agent. */
function platformOf(request) {
	const hint = (request.headers.get("sec-ch-ua-platform") ?? "")
		.replaceAll('"', "")
		.toLowerCase();
	const agent = request.headers.get("user-agent") ?? "";
	if (hint === "android" || ANDROID.test(agent)) {
		return "android";
	}
	if (APPLE_MOBILE.test(agent)) {
		return "ios";
	}
	if (hint === "windows" || WINDOWS.test(agent)) {
		return "windows";
	}
	if (hint === "macos" || MAC.test(agent)) {
		return "macos";
	}
	if (hint === "linux" || hint === "chrome os" || LINUX.test(agent)) {
		return "linux";
	}
	return "windows";
}

const megabytes = (bytes) => `${(bytes / 1_000_000).toFixed(1)} MB`;

const dateText = (iso) =>
	new Date(iso).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	});

/** Fill in the release and the visitor's platform. */
function personalise(response, release, platform) {
	const primary = PRIMARY[platform];
	const setText = (text) => ({
		element(element) {
			element.setInnerContent(text);
		},
	});
	let rewriter = new globalThis.HTMLRewriter()
		.on("[data-version]", setText(release.version))
		.on("[data-date]", {
			element(element) {
				element.setInnerContent(dateText(release.date));
				element.setAttribute("datetime", release.date.slice(0, 10));
			},
		})
		.on("[data-primary]", {
			element(element) {
				element.setAttribute("href", primary.href);
				element.setAttribute("data-platform", platform);
			},
		})
		.on("[data-primary-label]", {
			element(element) {
				element.setInnerContent(
					platform === "ios" ? "Open the web app" : "Download Ground"
				);
			},
		})
		.on("[data-primary-note]", {
			element(element) {
				const size = primary.size && release.files[primary.size]?.size;
				element.setInnerContent(
					size ? `${primary.note}, ${megabytes(size)}` : primary.note
				);
			},
		})
		.on("[data-secondary]", {
			element(element) {
				// On iPhone and iPad the main button already opens the web app.
				if (platform === "ios") {
					element.remove();
				}
			},
		})
		.on("[data-current-platform]", {
			element(element) {
				if (element.getAttribute("data-current-platform") === platform) {
					element.setAttribute("aria-current", "true");
				}
			},
		});
	for (const [name, file] of Object.entries(release.files)) {
		if (file.size) {
			rewriter = rewriter.on(
				`[data-size="${name}"]`,
				setText(megabytes(file.size))
			);
		}
	}
	const headers = new Headers(response.headers);
	headers.set("cache-control", "public, max-age=0, must-revalidate");
	headers.append("vary", "user-agent, sec-ch-ua-platform");
	headers.set("accept-ch", "sec-ch-ua-platform");
	return rewriter.transform(
		new Response(response.body, { headers, status: response.status })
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
		const response = await env.ASSETS.fetch(request);
		const type = response.headers.get("content-type") ?? "";
		if (!(response.ok && type.includes("text/html"))) {
			return response;
		}
		try {
			return personalise(response, await latestRelease(), platformOf(request));
		} catch {
			return response;
		}
	},
};
