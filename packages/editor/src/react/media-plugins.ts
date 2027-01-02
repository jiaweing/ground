import {
	BaseAudioPlugin,
	BaseFilePlugin,
	BaseImagePlugin,
	BaseVideoPlugin,
} from "@platejs/media";
import { toPlatePlugin } from "platejs/react";

/**
 * The same four plugins `@platejs/media/react` has. That file also brings an
 * image preview, upload rules and a toolbar Ground does not use, 70 KB that
 * each start of the app would load.
 */
export const AudioPlugin = toPlatePlugin(BaseAudioPlugin);
export const FilePlugin = toPlatePlugin(BaseFilePlugin);
export const ImagePlugin = toPlatePlugin(BaseImagePlugin);
export const VideoPlugin = toPlatePlugin(BaseVideoPlugin);
