"use client";

import { isWholePairingCode, typedPairingCode } from "@ground/sync/code-format";
import type { PairingView } from "@ground/sync/pairing";
import { Button } from "@ground/ui/components/button";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { Input } from "@ground/ui/components/input";
import { CircleCheckIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { CopyButton } from "@/components/copy-button";
import { timeLeft } from "@/lib/ago";
import { askSync } from "@/lib/folder-sync";
import { useNow } from "@/lib/now";

/** Whether this device shows the code or takes the other one's. */
export type PairingSide = "enter" | "show";

type Failure = Extract<PairingView, { state: "failed" }>["reason"];

/** A spinner that is there for less time than this only flickers. */
const SPINNER_MS = 150;

const FAILURES: Record<Failure, { again: boolean; line: string }> = {
	busy: {
		again: true,
		line: "That device is already pairing with another one.",
	},
	cancelled: {
		again: false,
		line: "Pairing was cancelled on the other device.",
	},
	expired: { again: true, line: "The code ran out of time." },
	lost: {
		again: true,
		line: "The connection dropped. Check that both devices are online.",
	},
	protocol: {
		again: false,
		line: "The two devices run different versions of Ground. Update both.",
	},
	"save-failed": {
		again: true,
		line: "Paired, but this device could not save it. Check the workspace folder is writable.",
	},
	self: {
		again: false,
		line: "That code is from this device. Enter it on the other one.",
	},
	"too-many-attempts": {
		again: false,
		line: "Too many wrong codes. Make a new code on the other device.",
	},
	unreachable: {
		again: true,
		line: "Could not reach the other device. Check that both are online.",
	},
	"wrong-code": {
		again: true,
		line: "That code did not match. Check it and try again.",
	},
};

/**
 * Pairing, one step at a time (docs/design/app-ui.md, Pairing dialog). The
 * steps are the sync program's own; closing the dialog ends the pairing.
 */
export function PairingDialog({
	onClose,
	pairing,
	side,
}: {
	onClose: () => void;
	pairing: PairingView;
	/** Null while closed. */
	side: PairingSide | null;
}) {
	const input = useRef<HTMLInputElement>(null);
	const close = () => {
		askSync({ do: "cancel" });
		onClose();
	};
	return (
		<Dialog
			className="md:w-[440px]"
			description="Connect this device with another one of yours"
			initialFocus={side === "enter" ? input : undefined}
			onOpenChange={(open) => {
				if (!open) {
					close();
				}
			}}
			open={side !== null}
			title="Pair a device"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">
					{pairing.state === "confirm" ? "Check the number" : "Pair a device"}
				</h2>
				<DialogClose
					aria-label="Close pairing"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-5 pt-1 pb-5">
				{side === null ? null : (
					<Step close={close} input={input} pairing={pairing} side={side} />
				)}
			</div>
		</Dialog>
	);
}

function Step({
	close,
	input,
	pairing,
	side,
}: {
	close: () => void;
	input: RefObject<HTMLInputElement | null>;
	pairing: PairingView;
	side: PairingSide;
}) {
	const [typed, setTyped] = useState("");
	const wrong = pairing.state === "failed" && pairing.reason === "wrong-code";
	if (pairing.state === "confirm") {
		return <ConfirmStep close={close} pairing={pairing} />;
	}
	if (pairing.state === "paired") {
		return (
			<>
				<p className="m-0 flex items-center gap-2 text-sm" role="status">
					<CircleCheckIcon className="size-5 shrink-0 text-brand" />
					Paired with {pairing.peerName}
				</p>
				<Buttons>
					<Button onClick={close} size="sm">
						Done
					</Button>
				</Buttons>
			</>
		);
	}
	if (pairing.state === "failed" && !(side === "enter" && wrong)) {
		return (
			<FailedStep
				again={() => askSync({ do: side === "show" ? "show-code" : "cancel" })}
				close={close}
				reason={pairing.reason}
				side={side}
			/>
		);
	}
	if (side === "show") {
		return <CodeStep close={close} pairing={pairing} />;
	}
	return (
		<EnterStep
			close={close}
			connecting={pairing.state === "connecting"}
			input={input}
			onTyped={setTyped}
			typed={typed}
			wrong={wrong}
		/>
	);
}

/** The code to type on the other device, once it is ready. */
function CodeStep({
	close,
	pairing,
}: {
	close: () => void;
	pairing: PairingView;
}) {
	return (
		<>
			<div className="flex h-24 flex-col items-center justify-center gap-3">
				{pairing.state === "code" ? (
					<>
						<output
							aria-label="Pairing code"
							className="select-text font-medium text-[28px] tabular-nums leading-none tracking-[0.06em]"
						>
							{pairing.code}
						</output>
						<CopyButton label="Copy" read={() => pairing.code} />
					</>
				) : (
					<Spinner label="Making a code" />
				)}
			</div>
			<div className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">
				<p className="m-0">
					Open Settings &gt; Sync on your other device and choose Enter a code.
				</p>
				{pairing.state === "code" ? (
					<Countdown until={pairing.expiresAt} />
				) : null}
			</div>
			<Buttons>
				<Button onClick={close} size="sm" variant="secondary">
					Cancel
				</Button>
			</Buttons>
		</>
	);
}

function EnterStep({
	close,
	connecting,
	input,
	onTyped,
	typed,
	wrong,
}: {
	close: () => void;
	connecting: boolean;
	input: RefObject<HTMLInputElement | null>;
	onTyped: (code: string) => void;
	typed: string;
	wrong: boolean;
}) {
	// The field was locked while it connected, and lost the focus.
	useEffect(() => {
		if (wrong) {
			input.current?.focus();
		}
	}, [input, wrong]);
	const id = useId();
	const whole = isWholePairingCode(typed);
	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				event.preventDefault();
				if (whole && !connecting) {
					askSync({ code: typed, do: "enter-code" });
				}
			}}
		>
			<div className="flex flex-col gap-2 text-[13px] text-muted-foreground">
				<label htmlFor={id}>Code from the other device</label>
				<Input
					aria-invalid={wrong}
					autoCapitalize="characters"
					autoComplete="off"
					className="h-11 px-4 text-[18px] text-foreground tabular-nums tracking-[0.06em] md:text-[18px]"
					disabled={connecting}
					id={id}
					onChange={(event) => onTyped(typedPairingCode(event.target.value))}
					placeholder="7KQ2M-X9D4R"
					ref={input}
					spellCheck={false}
					value={typed}
				/>
				{wrong ? (
					<span className="text-destructive" role="alert">
						{FAILURES["wrong-code"].line}
					</span>
				) : null}
			</div>
			<Buttons>
				<Button onClick={close} size="sm" type="button" variant="secondary">
					Cancel
				</Button>
				<Button disabled={!whole || connecting} size="sm" type="submit">
					{connecting ? (
						<LoaderCircleIcon className="animate-spin motion-reduce:animate-none" />
					) : null}
					{connecting ? "Connecting" : "Connect"}
				</Button>
			</Buttons>
		</form>
	);
}

/** Both screens show the same number; each user says so. */
function ConfirmStep({
	close,
	pairing,
}: {
	close: () => void;
	pairing: Extract<PairingView, { state: "confirm" }>;
}) {
	const { confirmedHere, confirmedThere, expiresAt, number, peerName } =
		pairing;
	return (
		<>
			<output
				aria-label="Number to check"
				className="py-4 text-center font-medium text-[40px] tabular-nums leading-none"
			>
				{number}
			</output>
			<div className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">
				<p className="m-0">
					Pairing with {peerName}. Both devices must show this number.
				</p>
				<Countdown until={expiresAt} />
				{confirmedThere && !confirmedHere ? (
					<p className="m-0" role="status">
						{peerName} confirmed
					</p>
				) : null}
			</div>
			{confirmedHere ? (
				<p
					className="m-0 flex h-8 items-center justify-end text-[13px] text-muted-foreground"
					role="status"
				>
					Waiting for {peerName}
				</p>
			) : (
				<Buttons>
					<Button onClick={close} size="sm" variant="secondary">
						Cancel
					</Button>
					<Button onClick={() => askSync({ do: "confirm" })} size="sm">
						They match
					</Button>
				</Buttons>
			)}
		</>
	);
}

function FailedStep({
	again,
	close,
	reason,
	side,
}: {
	again: () => void;
	close: () => void;
	reason: Failure;
	side: PairingSide;
}) {
	const { again: canRetry, line } = FAILURES[reason];
	const retry =
		side === "show" && reason === "expired" ? "New code" : "Try again";
	return (
		<>
			<p className="m-0 text-sm" role="alert">
				{line}
			</p>
			<Buttons>
				{canRetry ? (
					<Button onClick={again} size="sm">
						{retry}
					</Button>
				) : (
					<Button onClick={close} size="sm">
						Close
					</Button>
				)}
			</Buttons>
		</>
	);
}

function Buttons({ children }: { children: ReactNode }) {
	return (
		<div className="flex justify-end gap-2" data-phone-drawer="footer">
			{children}
		</div>
	);
}

function Countdown({ until }: { until: number }) {
	const now = useNow(1000);
	return <p className="m-0 tabular-nums">Expires in {timeLeft(until, now)}</p>;
}

/** Shows only when the wait is long enough to notice. */
function Spinner({ label }: { label: string }) {
	const [shown, setShown] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setShown(true), SPINNER_MS);
		return () => clearTimeout(timer);
	}, []);
	return shown ? (
		<LoaderCircleIcon
			aria-label={label}
			className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none"
			role="status"
		/>
	) : null;
}
