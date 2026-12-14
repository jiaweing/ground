"use client";

import { DownloadButton } from "@ground/ui/components/download-button";
import type { ReactNode } from "react";
import {
	CLI_FILES,
	cliUrl,
	INSTALLERS,
	LATEST_API,
	RELEASES_PAGE,
} from "@/lib/release";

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

let latest: Promise<Asset[]> | null = null;

/** The latest release's files, asked for once per visit. */
const latestAssets = (): Promise<Asset[]> => {
	latest ??= fetch(LATEST_API, {
		headers: { Accept: "application/vnd.github+json" },
	})
		.then((response) => {
			if (!response.ok) {
				throw new Error(`GitHub answered ${response.status}`);
			}
			return response.json() as Promise<{ assets: Asset[] }>;
		})
		.then((release) => release.assets)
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
		const asset = (await latestAssets()).find((file) =>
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

/** The desktop and Android apps, from the latest release. */
export function AppDownloads() {
	return (
		<ul className="not-prose my-6 flex list-none flex-col gap-2 p-0">
			{INSTALLERS.map((installer) => (
				<Row
					detail={installer.file}
					key={`${installer.system} ${installer.file}`}
					system={installer.system}
				>
					<DownloadButton
						aria-label={`Download Ground for ${installer.system}, ${installer.file}`}
						href={findInstaller(installer.find)}
					/>
				</Row>
			))}
		</ul>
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
					<DownloadButton
						aria-label={`Download ${file}`}
						href={cliUrl(file)}
					/>
				</Row>
			))}
		</ul>
	);
}
