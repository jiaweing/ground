// Ground's landing page: the theme switch, the phone menu as a bottom sheet, and copy buttons.
// The page works without this file; it only adds these.

const THEME_KEY = "ground:theme";
const root = document.documentElement;
const themeColor = { dark: "#131210", light: "#f3f0ea" };

function currentTheme() {
	return root.dataset.theme === "dark" ? "dark" : "light";
}

function paintTheme(theme) {
	root.dataset.theme = theme;
	for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
		meta.setAttribute("content", themeColor[theme]);
	}
	for (const button of document.querySelectorAll(".theme-toggle")) {
		button.setAttribute(
			"aria-label",
			theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
		);
	}
}

function setTheme(theme) {
	paintTheme(theme);
	try {
		localStorage.setItem(THEME_KEY, theme);
	} catch {
		// Storage can be off; the choice then lasts for this visit.
	}
}

paintTheme(currentTheme());

// A picture for the other theme, or for a wider screen, loads only when it
// shows (loading="lazy"). Reaching for the switch loads the other theme's hero
// pictures early, so they are there when the theme changes.
function loadOtherTheme() {
	const other = currentTheme() === "dark" ? "light" : "dark";
	for (const image of document.querySelectorAll(`.hero img.only-${other}`)) {
		image.loading = "eager";
	}
}

for (const button of document.querySelectorAll("[data-theme-toggle]")) {
	for (const name of ["pointerenter", "pointerdown", "focus"]) {
		button.addEventListener(name, loadOtherTheme, { once: true });
	}
	button.addEventListener("click", () => {
		setTheme(currentTheme() === "dark" ? "light" : "dark");
	});
}

// Follow the system theme while the visitor has not picked one.
matchMedia("(prefers-color-scheme: dark)").addEventListener(
	"change",
	(event) => {
		let saved = null;
		try {
			saved = localStorage.getItem(THEME_KEY);
		} catch {
			// No storage: follow the system.
		}
		if (!saved) {
			paintTheme(event.matches ? "dark" : "light");
		}
	}
);

// Phone menu: a <dialog> that slides up from the bottom.
const sheet = document.getElementById("menu");
const openButton = document.querySelector("[data-menu-open]");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

function closeSheet() {
	if (!sheet.open || sheet.classList.contains("closing")) {
		return;
	}
	if (reduceMotion.matches) {
		sheet.close();
		return;
	}
	sheet.style.transform = "";
	sheet.classList.add("closing");
	sheet.addEventListener(
		"animationend",
		() => {
			sheet.classList.remove("closing");
			sheet.close();
		},
		{ once: true }
	);
}

if (sheet && openButton) {
	openButton.addEventListener("click", () => {
		sheet.showModal();
		openButton.setAttribute("aria-expanded", "true");
	});

	sheet.addEventListener("close", () => {
		openButton.setAttribute("aria-expanded", "false");
		sheet.style.transform = "";
	});

	sheet.addEventListener("cancel", (event) => {
		event.preventDefault();
		closeSheet();
	});

	// A tap on the backdrop lands on the dialog itself, outside its box.
	sheet.addEventListener("click", (event) => {
		if (event.target !== sheet) {
			return;
		}
		const box = sheet.getBoundingClientRect();
		const inside =
			event.clientX >= box.left &&
			event.clientX <= box.right &&
			event.clientY >= box.top &&
			event.clientY <= box.bottom;
		if (!inside) {
			closeSheet();
		}
	});

	for (const link of sheet.querySelectorAll("[data-sheet-close]")) {
		link.addEventListener("click", () => {
			if (link.tagName === "A") {
				sheet.close();
			} else {
				closeSheet();
			}
		});
	}

	// Drag the grabber down to close.
	const grabber = sheet.querySelector("[data-sheet-grabber]");
	let startY = null;
	let lastY = 0;

	grabber.addEventListener("pointerdown", (event) => {
		startY = event.clientY;
		lastY = event.clientY;
		grabber.setPointerCapture(event.pointerId);
		sheet.style.transition = "none";
	});

	grabber.addEventListener("pointermove", (event) => {
		if (startY === null) {
			return;
		}
		lastY = event.clientY;
		const offset = Math.max(0, lastY - startY);
		sheet.style.transform = `translateY(${offset}px)`;
	});

	const endDrag = () => {
		if (startY === null) {
			return;
		}
		const offset = lastY - startY;
		startY = null;
		sheet.style.transition = "transform 0.2s ease";
		if (offset > 80) {
			sheet.close();
		} else {
			sheet.style.transform = "";
		}
	};

	grabber.addEventListener("pointerup", endDrag);
	grabber.addEventListener("pointercancel", endDrag);

	// Leaving the phone layout closes the menu.
	matchMedia("(min-width: 901px)").addEventListener("change", (event) => {
		if (event.matches && sheet.open) {
			sheet.close();
		}
	});
}

// Copy buttons.
for (const button of document.querySelectorAll("[data-copy]")) {
	button.addEventListener("click", async () => {
		const source = document.getElementById(button.dataset.copy);
		if (!source) {
			return;
		}
		try {
			await navigator.clipboard.writeText(source.textContent.trim());
			button.textContent = "Copied";
		} catch {
			button.textContent = "Select and copy";
		}
		setTimeout(() => {
			button.textContent = "Copy";
		}, 2000);
	});
}

// The page is a plain file and carries the release it was last deployed with.
// Show the latest one when it differs, and every date in the visitor's zone.
function showDates(iso) {
	for (const element of document.querySelectorAll("[data-date]")) {
		if (iso) {
			element.dateTime = iso;
		}
		element.textContent = new Date(element.dateTime).toLocaleDateString(
			"en-GB",
			{ day: "numeric", month: "long", year: "numeric" }
		);
	}
}

function showSizes(sizes) {
	for (const element of document.querySelectorAll("[data-size]")) {
		element.textContent = sizes[element.dataset.size] ?? element.textContent;
	}
	const current = document.querySelector(
		'[data-current-platform][aria-current="true"]'
	);
	const size = sizes[current?.dataset.currentPlatform];
	if (size) {
		document.querySelector("[data-primary-note]").textContent =
			`for ${current.textContent.trim()}, ${size}`;
	}
}

// The file names of a release, as in NAMES in worker.js.
const FILE_NAMES = {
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

// `/download/*` stops when the account is out of free worker requests for the
// day. The links then go straight to the files of the release on this page.
function linkFilesDirectly() {
	const version = document.querySelector("[data-version]").textContent.trim();
	for (const link of document.querySelectorAll('a[href^="/download/"]')) {
		const name = FILE_NAMES[link.getAttribute("href").split("/").at(-1)];
		if (name) {
			link.href = `https://github.com/jiaweing/ground/releases/download/v${version}/${name(version)}`;
		}
	}
}

async function showLatestRelease() {
	try {
		const response = await fetch("/release.json");
		if (response.status === 429) {
			linkFilesDirectly();
		}
		if (!response.ok) {
			return;
		}
		const release = await response.json();
		const versions = [...document.querySelectorAll("[data-version]")];
		if (versions.every((item) => item.textContent === release.version)) {
			return;
		}
		for (const element of versions) {
			element.textContent = release.version;
		}
		showDates(release.date);
		showSizes(release.sizes);
	} catch {
		// Offline or out of requests: the page keeps the release it came with.
	}
}

showDates();
showLatestRelease();
