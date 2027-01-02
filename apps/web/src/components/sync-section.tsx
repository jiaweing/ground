"use client";

import type { DeviceStatus } from "@ground/sync/engine";
import type { FolderSyncStatus } from "@ground/sync/folder-sync";
import { Button } from "@ground/ui/components/button";
import { Dialog } from "@ground/ui/components/dialog";
import { Input } from "@ground/ui/components/input";
import { Switch } from "@ground/ui/components/switch";
import { MonitorSmartphoneIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { PairingDialog, type PairingSide } from "@/components/pairing-dialog";
import { ProgressBar } from "@/components/progress-bar";
import { SecondaryButton } from "@/components/secondary-button";
import { ago } from "@/lib/ago";
import {
	askSync,
	canSyncFolder,
	restartSync,
	type SyncFailure,
	turnSyncOff,
	turnSyncOn,
	useFolderSync,
} from "@/lib/folder-sync";
import { useNow } from "@/lib/now";

const NAME_MAX = 64;
const MEGABYTE = 1_000_000;
/** "Last seen" moves on once a minute. */
const MINUTE = 60_000;

/** Settings, Sync (docs/design/app-ui.md, Sync). The computer app only. */
export function SyncSection({
	folder,
	onOpenFolder,
}: {
	/** The open workspace. */
	folder: string;
	onOpenFolder: () => void;
}) {
	const { download, failure, folder: syncing, status } = useFolderSync();
	if (!canSyncFolder(folder)) {
		return (
			<>
				<p className="m-0 text-[13px] text-muted-foreground">
					Sync works on a folder of Markdown files. Ground's own pages stay in
					this app.
				</p>
				<SecondaryButton className="self-start" onClick={onOpenFolder}>
					Open a Markdown folder
				</SecondaryButton>
			</>
		);
	}
	const on = syncing === folder;
	return (
		<>
			<div className="flex items-center justify-between gap-6">
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="font-medium text-sm">Sync this folder</span>
					<span className="text-[13px] text-muted-foreground">
						Straight between your devices, encrypted, with no account. The first
						time it downloads a part of about 40 MB.
					</span>
				</div>
				<Switch
					aria-label="Sync this folder"
					checked={on}
					onCheckedChange={(next) =>
						next ? turnSyncOn(folder) : turnSyncOff(folder)
					}
				/>
			</div>
			{on && failure ? <Failed failure={failure} folder={folder} /> : null}
			{on && !(failure || status) ? <Starting download={download} /> : null}
			{on && status ? <Devices status={status} /> : null}
		</>
	);
}

function Failed({ failure, folder }: { failure: SyncFailure; folder: string }) {
	const copied = failure.reason === "key-missing";
	return (
		<div className="flex flex-col items-start gap-3">
			<p className="m-0 text-[13px] text-destructive" role="alert">
				{copied
					? "This folder was paired on another computer, or is a copy. Start over to pair it as a new device."
					: failure.message}
			</p>
			<SecondaryButton onClick={() => restartSync(folder, copied)}>
				{copied ? "Start over" : "Try again"}
			</SecondaryButton>
		</div>
	);
}

function Starting({
	download,
}: {
	download: { loaded: number; total: number } | null;
}) {
	const size = (bytes: number) => Math.round(bytes / MEGABYTE);
	const text = download?.total
		? `Downloading sync, ${size(download.loaded)} of ${size(download.total)} MB`
		: "Starting sync";
	return (
		<div className="flex flex-col gap-2">
			<span className="text-[13px] text-muted-foreground" role="status">
				{text}
			</span>
			{download ? (
				<ProgressBar
					label="Downloading sync"
					value={download.total ? download.loaded / download.total : 0}
				/>
			) : null}
		</div>
	);
}

function Group({ children, label }: { children: ReactNode; label: string }) {
	return (
		<section aria-label={label} className="flex flex-col gap-3">
			<h3 className="m-0 font-medium text-[13px]">{label}</h3>
			{children}
		</section>
	);
}

function Devices({ status }: { status: FolderSyncStatus }) {
	const [side, setSide] = useState<PairingSide | null>(null);
	const [removing, setRemoving] = useState<DeviceStatus | null>(null);
	const now = useNow(MINUTE);
	const { deviceName, devices, files, pairing, relay } = status;
	const pair = (next: PairingSide) => {
		if (next === "show") {
			askSync({ do: "show-code" });
		}
		setSide(next);
	};
	return (
		<>
			<Group label="This device">
				<DeviceName key={deviceName} name={deviceName} />
				<p className="m-0 text-[13px] text-muted-foreground">
					{relay
						? "Reachable from any network"
						: "Reachable on this network only"}
				</p>
			</Group>
			<Group label="Paired devices">
				{devices.length === 0 ? (
					<p className="m-0 text-[13px] text-muted-foreground">
						No paired devices
					</p>
				) : (
					<ul className="m-0 flex list-none flex-col gap-2 p-0">
						{devices.map((device) => (
							<DeviceRow
								device={device}
								key={device.id}
								now={now}
								onRemove={() => setRemoving(device)}
							/>
						))}
					</ul>
				)}
				<FileNotes files={files} />
			</Group>
			<Group label="Pair a device">
				<div className="flex gap-2">
					<Button onClick={() => pair("show")} size="sm">
						Show a code
					</Button>
					<Button onClick={() => pair("enter")} size="sm" variant="secondary">
						Enter a code
					</Button>
				</div>
			</Group>
			<PairingDialog
				onClose={() => setSide(null)}
				pairing={pairing}
				side={side}
			/>
			<RemoveDialog device={removing} onClose={() => setRemoving(null)} />
		</>
	);
}

/** Saved on Enter and when the field loses the focus. Empty puts the old name back. */
function DeviceName({ name }: { name: string }) {
	const id = useId();
	const [typed, setTyped] = useState(name);
	const save = () => {
		const next = typed.trim();
		if (next && next !== name) {
			askSync({ do: "rename", name: next });
		} else {
			setTyped(name);
		}
	};
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 font-medium text-sm">
			<label htmlFor={id}>Device name</label>
			<Input
				autoComplete="off"
				className="h-8 font-normal md:w-60"
				id={id}
				maxLength={NAME_MAX}
				onBlur={save}
				onChange={(event) => setTyped(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.currentTarget.blur();
					}
				}}
				spellCheck={false}
				value={typed}
			/>
		</div>
	);
}

const lastSeen = ({ lastSeen: time }: DeviceStatus, now: number): string =>
	time === null ? "Not seen yet" : `Last seen ${ago(time, now)}`;

function DeviceRow({
	device,
	now,
	onRemove,
}: {
	device: DeviceStatus;
	now: number;
	onRemove: () => void;
}) {
	return (
		<li className="group flex min-h-12 items-center gap-3 rounded-2xl bg-muted py-1.5 pr-2 pl-3.5">
			<MonitorSmartphoneIcon className="size-4 shrink-0 text-muted-foreground" />
			<div className="flex min-w-0 flex-1 flex-col">
				<span className="truncate font-medium text-sm">{device.name}</span>
				<span className="flex items-center gap-1.5 text-muted-foreground text-xs">
					{device.online ? (
						<>
							<span className="size-1.5 rounded-full bg-brand" />
							Online
						</>
					) : (
						lastSeen(device, now)
					)}
				</span>
			</div>
			<Button
				aria-label={`Remove ${device.name}`}
				className="opacity-0 pointer-coarse:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-accent"
				onClick={onRemove}
				size="sm"
				variant="ghost"
			>
				Remove
			</Button>
		</li>
	);
}

/** What holds files back, if anything does. */
function FileNotes({ files }: { files: FolderSyncStatus["files"] }) {
	const { paused, problems } = files;
	if (paused) {
		return (
			<p className="m-0 text-[13px] text-muted-foreground" role="status">
				Paused: the notes are not in the folder now. Sync goes on when they are
				back.
			</p>
		);
	}
	if (problems.length === 0) {
		return null;
	}
	return (
		<details className="text-[13px] text-muted-foreground">
			<summary className="cursor-pointer">
				{problems.length === 1
					? "1 file does not sync"
					: `${problems.length} files do not sync`}
			</summary>
			<ul className="m-0 flex list-none flex-col gap-1 p-0 pt-2">
				{problems.map(({ path, reason }) => (
					<li className="break-words" key={path}>
						{path}: {reason}
					</li>
				))}
			</ul>
		</details>
	);
}

function RemoveDialog({
	device,
	onClose,
}: {
	device: DeviceStatus | null;
	onClose: () => void;
}) {
	return (
		<Dialog
			className="md:w-[400px]"
			description="Stop syncing with this device"
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={device !== null}
			title={`Remove ${device?.name ?? "device"}`}
		>
			<div className="flex flex-col gap-4 p-5">
				<div className="flex flex-col gap-1">
					<h2 className="m-0 break-words font-medium text-base">
						Remove {device?.name}?
					</h2>
					<p className="m-0 text-muted-foreground text-sm">
						It stops syncing with this device. Notes already on it stay there.
					</p>
				</div>
				<div className="flex justify-end gap-2" data-phone-drawer="footer">
					<SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
					<button
						className="tap-h h-8 rounded-full bg-destructive px-3 font-medium text-sm text-white hover:bg-destructive/90"
						onClick={() => {
							if (device) {
								askSync({ do: "remove", id: device.id });
							}
							onClose();
						}}
						type="button"
					>
						Remove
					</button>
				</div>
			</div>
		</Dialog>
	);
}
