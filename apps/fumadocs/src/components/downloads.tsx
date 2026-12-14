"use client";

import { DownloadButton } from "@ground/ui/components/download-button";
import { type ReactNode, useEffect, useState } from "react";
import {
	CLI_FILES,
	cliUrl,
	INSTALLERS,
	type Installer,
	LATEST_API,
	RELEASES_PAGE,
} from "@/lib/release";
import { appUrl } from "@/lib/shared";
import { useSystem } from "@/lib/system";

/**
 * Download buttons for the files in Ground's latest GitHub release. GitHub
 * serves them from another site that does not let a page read them, so the
 * browser downloads each file itself and keeps its progress; the button says
 * "Download started" and shows no percentage.
 */

interface Asset {
	browser_download_url: string;
	name: string;
}

interface Release {
	assets: Asset[];
	tag_name: string;
}

let latest: Promise<Release> | null = null;

/** The latest release, asked for once per visit. */
const latestRelease = (): Promise<Release> => {
	latest ??= fetch(LATEST_API, {
		headers: { Accept: "application/vnd.github+json" },
	})
		.then((response) => {
			if (!response.ok) {
				throw new Error(`GitHub answered ${response.status}`);
			}
			return response.json() as Promise<Release>;
		})
		.catch((error: unknown) => {
			latest = null;
			throw error;
		});
	return latest;
};

/**
 * The address of the latest file whose name matches. Installer names carry
 * the version, so they are looked up when the button is pressed. When GitHub
 * cannot be asked, the release page opens instead (a new tab would be
 * blocked this long after the press).
 */
const findInstaller = (pattern: RegExp) => async (): Promise<string> => {
	try {
		const asset = (await latestRelease()).assets.find((file) =>
			pattern.test(file.name)
		);
		if (!asset) {
			throw new Error("No such file in the latest release");
		}
		return asset.browser_download_url;
	} catch (error) {
		window.location.assign(RELEASES_PAGE);
		throw error;
	}
};

const LEADING_V = /^v/;

/** The latest version, such as "0.2.1"; null until GitHub answered, and when it cannot be asked. */
const useLatestVersion = (): string | null => {
	const [version, setVersion] = useState<string | null>(null);
	useEffect(() => {
		let live = true;
		latestRelease().then(
			(release) => {
				if (live) {
					setVersion(release.tag_name.replace(LEADING_V, ""));
				}
			},
			() => undefined
		);
		return () => {
			live = false;
		};
	}, []);
	return version;
};

function Row({
	children,
	detail,
	system,
}: {
	children: ReactNode;
	detail: ReactNode;
	system: string;
}) {
	return (
		<li className="m-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-(--ground-fill) py-2 pr-2 pl-4">
			<span className="flex min-w-0 flex-col">
				<span className="font-medium text-fd-foreground text-sm">{system}</span>
				<span className="text-fd-muted-foreground text-xs">{detail}</span>
			</span>
			{children}
		</li>
	);
}

/** The one download for the visitor's system, above the list of every file. */
function Yours({
	children,
	detail,
	title,
}: {
	children: ReactNode;
	detail: string;
	title: string;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl bg-(--ground-fill) p-5">
			<span className="flex min-w-0 flex-col gap-0.5">
				<span className="font-medium text-fd-foreground text-lg">{title}</span>
				<span className="text-fd-muted-foreground text-sm">{detail}</span>
			</span>
			{children}
		</div>
	);
}

const installerButton = (installer: Installer, primary: boolean) => (
	<DownloadButton
		aria-label={`Download Ground for ${installer.title}, ${installer.file}`}
		href={findInstaller(installer.find)}
		variant={primary ? "primary" : "secondary"}
	/>
);

/**
 * The desktop and Android apps, from the latest release: the file for the
 * visitor's system first, then every file. An iPhone or iPad has no app, so
 * it gets the web app.
 */
export function AppDownloads() {
	const system = useSystem();
	const version = useLatestVersion();
	const yours = INSTALLERS.find((installer) => installer.system === system);
	const others = INSTALLERS.filter((installer) => installer !== yours);
	return (
		<div className="not-prose my-6 flex flex-col gap-2">
			{yours ? (
				<Yours
					detail={
						version ? `Version ${version} · ${yours.file}` : yours.file
					}
					title={`Ground for ${yours.title}`}
				>
					{installerButton(yours, true)}
				</Yours>
			) : null}
			{system === "ios" ? (
				<Yours
					detail="Runs in the browser, with pages kept on this device"
					title="Ground for iPhone and iPad"
				>
					<a
						className="flex h-9 items-center rounded-full bg-fd-foreground px-4 font-medium text-fd-background text-sm"
						href={appUrl}
					>
						Open Ground
					</a>
				</Yours>
			) : null}
			<ul className="m-0 flex list-none flex-col gap-2 p-0">
				{others.map((installer) => (
					<Row
						detail={installer.file}
						key={`${installer.system} ${installer.file}`}
						system={installer.title}
					>
						{installerButton(installer, false)}
					</Row>
				))}
			</ul>
		</div>
	);
}

export function CliDownloads() {
	return (
		<ul className="not-prose my-6 flex list-none flex-col gap-2 p-0">
			{CLI_FILES.map(({ file, system }) => (
				<Row
					detail={<code className="font-mono">{file}</code>}
					key={file}
					system={system}
				>
					<DownloadButton aria-label={`Download ${file}`} href={cliUrl(file)} />
				</Row>
			))}
		</ul>
	);
}
