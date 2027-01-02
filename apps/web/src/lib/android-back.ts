import { closeTopLayer, watchLayers } from "@ground/ui/lib/back";

interface Listener {
	unregister: () => Promise<void>;
}

/** The part of Tauri's own script (`withGlobalTauri`) that Back needs. */
interface TauriWindow extends Window {
	__TAURI__?: {
		app?: {
			onBackButtonPress?: (
				handler: (press: { canGoBack: boolean }) => void
			) => Promise<Listener>;
		};
	};
}

const ANDROID = /\bAndroid\b/;

const onBack = ({ canGoBack }: { canGoBack: boolean }) => {
	// The last drawer may be sliding out while Back is pressed once more.
	if (!closeTopLayer() && canGoBack) {
		window.history.back();
	}
};

/**
 * In the Android app Back closes the drawer, menu or dialog on top, one at a
 * time. It is taken over only while something is open: otherwise Android goes
 * to the previous page, or leaves the app when there is none.
 */
export const watchBack = (): (() => void) => {
	const app = (window as TauriWindow).__TAURI__?.app;
	if (!(app?.onBackButtonPress && ANDROID.test(navigator.userAgent))) {
		return () => undefined;
	}
	const { onBackButtonPress } = app;
	let listening: Promise<Listener | undefined> | undefined;
	return watchLayers((open) => {
		if (open) {
			listening = onBackButtonPress(onBack).catch(() => undefined);
			return;
		}
		listening
			?.then((listener) => listener?.unregister())
			.catch(() => undefined);
		listening = undefined;
	});
};
