"use client";

import { Input } from "@ground/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { CheckIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ModelOption, ModelValue, sizeLabel } from "@/components/model-select";
import { ProgressBar } from "@/components/progress-bar";
import { SecondaryButton } from "@/components/secondary-button";
import {
	type ChatModelSettings,
	type ChatProvider,
	emptySettings,
	listModels,
	markWorks,
	PROVIDERS,
	saveChatModel,
	testChatModel,
	useChatModel,
} from "@/lib/chat-model";
import {
	cpuOnly,
	DEFAULT_WEB_CHAT_MODEL,
	DESKTOP_CHAT_MODELS,
	defaultDesktopModel,
	desktopChatModelById,
	type Machine,
	memoryLabel,
	pickQuant,
	quantFor,
	WEB_CHAT_MODELS,
	webChatModelById,
} from "@/lib/chat-models";
import { isComputerApp } from "@/lib/desktop-folder";
import {
	cancelLocalDownload,
	deleteUnusedLocalModels,
	localDownloaded,
	prepareLocalModel,
	refreshLocalChat,
	unusedDownloads,
	useLocalChat,
} from "@/lib/local-chat";

const PROVIDER_ORDER: ChatProvider[] = [
	"device",
	"openai",
	"anthropic",
	"ollama",
	"llamacpp",
];

type TestState =
	| { kind: "idle" }
	| { kind: "testing" }
	| { kind: "works" }
	| { kind: "failed"; message: string };

const PROVIDER_ITEMS = PROVIDER_ORDER.map((id) => ({
	label: PROVIDERS[id].label,
	value: id,
}));

/**
 * Settings > AI > Chat model (docs/design/app-ui.md, AI settings): the model
 * for Ask AI and AI writing. "On this device" is the default and downloads its
 * model on pick; for the others Test saves the settings and checks them with
 * one call.
 */
export function ChatModelSection() {
	const saved = useChatModel();
	const [draft, setDraft] = useState<ChatModelSettings>(
		() => saved.settings ?? emptySettings("device")
	);
	const [replacingKey, setReplacingKey] = useState(false);
	const [models, setModels] = useState<string[]>([]);
	const [test, setTest] = useState<TestState>(
		saved.works ? { kind: "works" } : { kind: "idle" }
	);
	const provider = PROVIDERS[draft.provider];
	const keySaved =
		provider.key &&
		!replacingKey &&
		saved.settings?.provider === draft.provider &&
		Boolean(saved.settings.apiKey) &&
		draft.apiKey === saved.settings.apiKey;

	// Fill the model list once the provider answers; quietly empty when it cannot.
	const canList =
		Boolean(draft.baseUrl || draft.provider === "anthropic") &&
		(!provider.key || Boolean(draft.apiKey));
	useEffect(() => {
		if (!canList) {
			setModels([]);
			return;
		}
		const abort = new AbortController();
		const timer = setTimeout(() => {
			listModels(draft, abort.signal).then(setModels, () => setModels([]));
		}, 400);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [canList, draft]);

	const update = (patch: Partial<ChatModelSettings>) => {
		setDraft((old) => ({ ...old, ...patch }));
		setTest({ kind: "idle" });
	};

	const pickProvider = (next: ChatProvider) => {
		const keep = saved.settings?.provider === next ? saved.settings : null;
		const settings = keep ?? emptySettings(next);
		setDraft(settings);
		setReplacingKey(false);
		setTest({ kind: "idle" });
		if (next === "device" && !keep) {
			// Nothing to test: it runs here, so it is in use at once.
			saveChatModel(settings);
		}
	};

	const runTest = async () => {
		const settings = { ...draft, model: draft.model.trim() };
		saveChatModel(settings);
		setReplacingKey(false);
		setTest({ kind: "testing" });
		try {
			await testChatModel(settings);
			markWorks();
			setTest({ kind: "works" });
		} catch (error) {
			setTest({
				kind: "failed",
				message: error instanceof Error ? error.message : String(error),
			});
		}
	};

	const removeKey = () => {
		const next = { ...draft, apiKey: "" };
		setDraft(next);
		saveChatModel(saved.settings ? next : null);
		setTest({ kind: "idle" });
	};

	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h3 className="m-0 font-medium text-[13px]">Chat model</h3>
				<p className="m-0 text-[13px] text-muted-foreground">
					{draft.provider === "device"
						? "Answers questions about your notes in Ask AI and helps you write. Runs on this device, so your notes stay on it."
						: "Answers questions about your notes in Ask AI and helps you write. The key stays in this browser and goes only to the provider."}
				</p>
			</div>
			<Field label="Provider">
				<Select
					items={PROVIDER_ITEMS}
					onValueChange={(id) => {
						if (id) {
							pickProvider(id as ChatProvider);
						}
					}}
					value={draft.provider}
				>
					<SelectTrigger aria-label="Provider">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{PROVIDER_ITEMS.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			{draft.provider === "device" ? (
				<DeviceModel
					onPick={(model) => {
						const settings = { ...emptySettings("device"), model };
						setDraft(settings);
						saveChatModel(settings);
						prepareLocalModel(model);
					}}
					value={draft.model}
				/>
			) : (
				<BroughtModel
					draft={draft}
					keySaved={keySaved}
					models={models}
					onRemoveKey={removeKey}
					onReplaceKey={() => {
						setReplacingKey(true);
						update({ apiKey: "" });
					}}
					onTest={runTest}
					test={test}
					update={update}
				/>
			)}
		</section>
	);
}

/** Base URL, key and model name for a provider the user brings, and Test. */
function BroughtModel({
	draft,
	keySaved,
	models,
	onRemoveKey,
	onReplaceKey,
	onTest,
	test,
	update,
}: {
	draft: ChatModelSettings;
	keySaved: boolean;
	models: string[];
	onRemoveKey: () => void;
	onReplaceKey: () => void;
	onTest: () => void;
	test: TestState;
	update: (patch: Partial<ChatModelSettings>) => void;
}) {
	const provider = PROVIDERS[draft.provider];
	return (
		<>
			{draft.provider === "anthropic" ? null : (
				<Field label="Base URL">
					<Input
						aria-label="Base URL"
						className="bg-muted"
						onChange={(event) => update({ baseUrl: event.target.value })}
						placeholder={provider.baseUrl}
						spellCheck={false}
						value={draft.baseUrl}
					/>
				</Field>
			)}
			{provider.key ? (
				<Field label="API key">
					{keySaved ? (
						<div className="flex h-8 items-center gap-2">
							<span className="flex-1 text-sm">Saved</span>
							<SecondaryButton onClick={onReplaceKey}>Replace</SecondaryButton>
							<SecondaryButton onClick={onRemoveKey}>Remove</SecondaryButton>
						</div>
					) : (
						<Input
							aria-label="API key"
							autoComplete="off"
							className="bg-muted"
							onChange={(event) =>
								update({ apiKey: event.target.value.trim() })
							}
							spellCheck={false}
							type="password"
							value={draft.apiKey}
						/>
					)}
				</Field>
			) : null}
			<Field label="Model">
				{models.length > 0 ? (
					<ModelPicker
						models={models}
						onPick={(model) => update({ model })}
						value={draft.model}
					/>
				) : (
					<Input
						aria-label="Model"
						className="bg-muted"
						onChange={(event) => update({ model: event.target.value })}
						placeholder="Model name"
						spellCheck={false}
						value={draft.model}
					/>
				)}
			</Field>
			<div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
				<SecondaryButton
					disabled={
						test.kind === "testing" ||
						!draft.model.trim() ||
						(provider.key && !draft.apiKey)
					}
					onClick={onTest}
				>
					{test.kind === "testing" ? "Testing" : "Test"}
				</SecondaryButton>
				{test.kind === "works" ? (
					<span className="flex items-center gap-1.5 text-sm">
						<CheckIcon className="size-4 text-brand" />
						Works
					</span>
				) : null}
				{test.kind === "failed" ? (
					<span className="min-w-0 text-[13px] text-destructive" role="alert">
						{test.message}
					</span>
				) : null}
			</div>
		</>
	);
}

/** Which models the picker lists: Gemma 4 sizes in the desktop app, the small web models elsewhere. */
const deviceItems = (machine: Machine | null) =>
	isComputerApp()
		? DESKTOP_CHAT_MODELS.map((model) => {
				const quant = machine
					? pickQuant(model, machine)
					: quantFor(model, null);
				return {
					detail: quant
						? `${model.detail}, ${sizeLabel(quant.size)}`
						: "Needs more memory than this computer has",
					disabled: !quant,
					id: model.id,
					name: model.name,
				};
			})
		: WEB_CHAT_MODELS.map((model) => ({
				detail: model.detail,
				disabled: false,
				id: model.id,
				name: model.name,
			}));

/** "Quality Q4_K_M, picked for this computer's 16 GB of memory and a graphics card with 8 GB." */
const quantNote = (id: string, machine: Machine | null): string | null => {
	const model = desktopChatModelById(id);
	if (!(model && machine)) {
		return null;
	}
	const quant = pickQuant(model, machine);
	if (!quant) {
		return null;
	}
	let card = ", no graphics card";
	if (machine.unified) {
		card = ", shared with the graphics chip";
	} else if (!cpuOnly(machine)) {
		card = ` and a graphics card with ${memoryLabel(machine.vram)}`;
	}
	return `Quality ${quant.name}, picked for this computer's ${memoryLabel(machine.ram)} of memory${card}.`;
};

/**
 * The model on this device: a picker that downloads the model picked, its
 * download progress, and what is downloaded but not in use.
 */
function DeviceModel({
	onPick,
	value,
}: {
	onPick: (model: string) => void;
	value: string;
}) {
	const local = useLocalChat();
	const desktop = isComputerApp();
	const items = deviceItems(local.machine);
	let id = value;
	if (desktop && !desktopChatModelById(id)) {
		id = defaultDesktopModel(local.machine);
	} else if (!(desktop || webChatModelById(id))) {
		id = DEFAULT_WEB_CHAT_MODEL;
	}
	const picked = items.find((item) => item.id === id);
	const downloaded = localDownloaded(local, id);
	const unused = unusedDownloads(id);
	const note = desktop ? quantNote(id, local.machine) : null;

	useEffect(() => {
		refreshLocalChat().catch(() => undefined);
	}, []);

	return (
		<>
			<Field label="Model">
				<Select
					items={items.map((item) => ({ label: item.name, value: item.id }))}
					onValueChange={(next) => {
						if (next) {
							onPick(next);
						}
					}}
					value={id}
				>
					<SelectTrigger aria-label="Model" className="h-10">
						<SelectValue>
							{() =>
								picked ? (
									<ModelValue detail={picked.detail} name={picked.name} />
								) : null
							}
						</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{items.map((item) => (
							<SelectItem
								disabled={item.disabled}
								key={item.id}
								value={item.id}
							>
								<ModelOption
									detail={item.detail}
									downloaded={item.id !== id && localDownloaded(local, item.id)}
									name={item.name}
								/>
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</Field>
			{note ? (
				<p className="m-0 text-[13px] text-muted-foreground">{note}</p>
			) : null}
			{local.downloading ? (
				<div className="flex items-center gap-3">
					<div className="flex min-w-0 flex-1 flex-col gap-1.5">
						<span className="text-muted-foreground text-xs">Downloading</span>
						<ProgressBar
							label={`Downloading ${picked?.name ?? "the chat model"}`}
							value={
								local.downloading.loaded / Math.max(1, local.downloading.total)
							}
						/>
					</div>
					<SecondaryButton onClick={cancelLocalDownload}>
						Cancel
					</SecondaryButton>
				</div>
			) : null}
			{downloaded || local.downloading ? null : (
				<p className="m-0 text-[13px] text-muted-foreground">
					Downloads the first time you ask.
				</p>
			)}
			{local.error ? (
				<p className="m-0 text-[13px] text-destructive" role="alert">
					{local.error}
				</p>
			) : null}
			{unused.keys.length > 0 ? (
				<div>
					<SecondaryButton
						disabled={Boolean(local.downloading)}
						onClick={() => {
							deleteUnusedLocalModels(id).catch(() => undefined);
						}}
					>
						{`Delete unused downloads (${sizeLabel(unused.size)})`}
					</SecondaryButton>
				</div>
			) : null}
		</>
	);
}

/** The provider's models as a picker; a saved name it does not list stays first. */
function ModelPicker({
	models,
	onPick,
	value,
}: {
	models: string[];
	onPick: (model: string) => void;
	value: string;
}) {
	const names = value && !models.includes(value) ? [value, ...models] : models;
	return (
		<Select
			onValueChange={(model) => {
				if (model) {
					onPick(model);
				}
			}}
			value={value || null}
		>
			<SelectTrigger aria-label="Model">
				<SelectValue placeholder="Pick a model" />
			</SelectTrigger>
			<SelectContent className="max-h-[min(18rem,var(--available-height))]">
				{names.map((name) => (
					<SelectItem key={name} value={name}>
						{name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function Field({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="grid gap-1.5 md:grid-cols-[120px_minmax(0,1fr)] md:items-center md:gap-3">
			<span className="text-[13px] text-muted-foreground">{label}</span>
			<div className="min-w-0">{children}</div>
		</div>
	);
}
