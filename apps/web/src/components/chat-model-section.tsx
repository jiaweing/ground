"use client";

import { Input } from "@ground/ui/components/input";
import { CheckIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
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

const PROVIDER_ORDER: ChatProvider[] = [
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

const FIELD = "h-8 w-full rounded-md bg-muted px-2.5 text-sm outline-none";

/**
 * Settings > AI > Chat model (docs/design/app-ui.md, AI settings): the model the
 * user brings for Ask AI. Test saves the settings and checks them with one call.
 */
export function ChatModelSection() {
	const saved = useChatModel();
	const [draft, setDraft] = useState<ChatModelSettings>(
		() => saved.settings ?? emptySettings("openai")
	);
	const [replacingKey, setReplacingKey] = useState(false);
	const [models, setModels] = useState<string[]>([]);
	const [test, setTest] = useState<TestState>(
		saved.works ? { kind: "works" } : { kind: "idle" }
	);
	const listId = useId();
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
		setDraft(keep ?? emptySettings(next));
		setReplacingKey(false);
		setTest({ kind: "idle" });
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
					Answers questions about your notes in Ask AI. The key stays in this
					browser and goes only to the provider.
				</p>
			</div>
			<Field label="Provider">
				<select
					aria-label="Provider"
					className={FIELD}
					onChange={(event) => pickProvider(event.target.value as ChatProvider)}
					value={draft.provider}
				>
					{PROVIDER_ORDER.map((id) => (
						<option key={id} value={id}>
							{PROVIDERS[id].label}
						</option>
					))}
				</select>
			</Field>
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
							<SecondaryButton
								onClick={() => {
									setReplacingKey(true);
									update({ apiKey: "" });
								}}
							>
								Replace
							</SecondaryButton>
							<SecondaryButton onClick={removeKey}>Remove</SecondaryButton>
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
				<Input
					aria-label="Model"
					className="bg-muted"
					list={models.length > 0 ? listId : undefined}
					onChange={(event) => update({ model: event.target.value })}
					placeholder={models[0] ?? "Model name"}
					spellCheck={false}
					value={draft.model}
				/>
				{models.length > 0 ? (
					<datalist id={listId}>
						{models.map((model) => (
							<option key={model} value={model} />
						))}
					</datalist>
				) : null}
			</Field>
			<div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
				<SecondaryButton
					disabled={
						test.kind === "testing" ||
						!draft.model.trim() ||
						(provider.key && !draft.apiKey)
					}
					onClick={runTest}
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
		</section>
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
