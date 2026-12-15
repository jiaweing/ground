#!/bin/bash
# Installs a released Ground from its .dmg on a macOS runner, screenshots the disk image window
# and the first start, then waits for the "Restart to update" prompt, takes it and shows the new
# version in Settings. Usage: macos-update-proof.sh <from-version> <out-dir>
set -uo pipefail
from=${1:?from version}; out=${2:?out dir}
mkdir -p "$out"
n=0
shot() { n=$((n + 1)); f=$(printf "%s/%02d-%s.png" "$out" "$n" "$1"); screencapture -x "$f" && echo "shot $f"; }
# Finds an element in Ground's window whose title, description or value holds the text (web view
# buttons often carry their label on a child text element). Prints "<role> <x> <y>" for its centre,
# presses it first when the second argument is "press" and it is a button, or prints "none".
finder=$(mktemp -t find).js
cat > "$finder" <<'JS'
function run(argv) {
	const [text, mode] = argv;
	const proc = Application("System Events").processes.byName("Ground");
	function label(e) {
		let s = "";
		for (const f of ["title", "description", "value", "name"]) {
			try { s += "|" + String(e[f]()); } catch (_) {}
		}
		return s;
	}
	function walk(e, depth) {
		if (depth > 30) return null;
		let kids = [];
		try { kids = e.uiElements(); } catch (_) { return null; }
		for (const k of kids) {
			if (label(k).includes(text)) {
				const role = k.role();
				const p = k.position(), s = k.size();
				if (mode === "press" && role === "AXButton") {
					try { k.actions.byName("AXPress").perform(); return "pressed " + role; } catch (_) {}
				}
				return role + " " + Math.round(p[0] + s[0] / 2) + " " + Math.round(p[1] + s[1] / 2);
			}
			const r = walk(k, depth + 1);
			if (r) return r;
		}
		return null;
	}
	try { return walk(proc.windows[0], 0) || "none"; } catch (e) { return "none " + e; }
}
JS
clicker=$(mktemp -t click).swift
cat > "$clicker" <<'SWIFT'
import CoreGraphics
import Foundation
let a = CommandLine.arguments
let p = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
	CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
	usleep(120000)
}
SWIFT
# button <text> <find|press> [tries]: waits for that text in Ground's window, and with "press"
# presses its button (AXPress, else a mouse click on its centre). Returns 0 when it was there.
button() {
	for _ in $(seq 1 "${3:-60}"); do
		r=$(osascript -l JavaScript "$finder" "$1" "$2" 2>&1)
		case "$r" in
		none*) sleep 3; continue ;;
		pressed*) echo "$r: $1"; return 0 ;;
		*)
			echo "found $1: $r"
			if [ "$2" = press ]; then
				set -- "$1" "$2" $r
				swift "$clicker" "$4" "$5" && echo "clicked $1 at $4,$5"
			fi
			return 0 ;;
		esac
	done
	echo "no '$1': $r"; return 1
}
version() { defaults read /Applications/Ground.app/Contents/Info CFBundleShortVersionString; }

dmg="Ground_${from}_universal.dmg"
curl -fsSL -o "/tmp/$dmg" "https://github.com/jiaweing/ground/releases/download/v${from}/${dmg}"
mnt=$(hdiutil attach -nobrowse "/tmp/$dmg" | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -1)
open "$mnt"; sleep 5; shot dmg-window
osascript -e 'tell application "Finder" to close every window' || true
rm -rf /Applications/Ground.app
cp -R "$mnt/Ground.app" /Applications/
hdiutil detach "$mnt" -quiet || true
xattr -dr com.apple.quarantine /Applications/Ground.app || true
echo "installed $(version)"

open /Applications/Ground.app
sleep 15; shot app-first-start
button "Restart to update" find 60 || { shot no-prompt; exit 1; }
sleep 1; shot update-prompt
button "Restart to update" press 5 || exit 1
sleep 4; shot update-installing
# The updater swaps the app bundle and starts the new version.
for _ in $(seq 1 60); do
	pgrep -x ground-desktop > /dev/null && [ "$(version)" != "$from" ] && break
	sleep 3
done
sleep 12
echo "after update $(version)"
echo "running: $(pgrep -x ground-desktop | wc -l | tr -d ' ') ground-desktop process(es)"; ps -axo pid,lstart,comm | grep -i ground | grep -v grep
osascript -e 'tell application "System Events" to set frontmost of process "Ground" to true'; sleep 2
# Settings: Cmd+, opens it; the palette (Cmd+K, "Settings") is the fallback.
osascript -e 'tell application "System Events" to keystroke "," using command down'; sleep 3
if ! button "Check for updates" find 3; then
	osascript -e 'tell application "System Events" to keystroke "k" using command down'; sleep 2
	osascript -e 'tell application "System Events" to keystroke "Settings"'; sleep 2
	osascript -e 'tell application "System Events" to key code 36'; sleep 4
	button "Check for updates" find 3 || echo "warning: Settings not open"
fi
shot updated-version
[ "$(version)" != "$from" ] && echo "UPDATED $from -> $(version)"
