#!/bin/bash
# Installs a released Ground from its .dmg on a macOS runner, screenshots the disk image window
# and the first start, then waits for the "Restart to update" prompt, takes it and shows the new
# version in Settings. Usage: macos-update-proof.sh <from-version> <out-dir>
set -uo pipefail
from=${1:?from version}; out=${2:?out dir}
mkdir -p "$out"
n=0
shot() { n=$((n + 1)); f=$(printf "%s/%02d-%s.png" "$out" "$n" "$1"); screencapture -x "$f" && echo "shot $f"; }
# button <name> <find|press> [tries]: waits for a button with that name in Ground's window,
# and clicks it with "press". Returns 0 when it was there.
button() {
	for _ in $(seq 1 "${3:-60}"); do
		r=$(osascript <<EOF 2>&1
tell application "System Events" to tell process "Ground"
	repeat with e in (entire contents of window 1)
		try
			if (role of e is "AXButton") and ((name of e is "$1") or (description of e is "$1") or (title of e is "$1")) then
				if "$2" is "press" then click e
				return "found"
			end if
		end try
	end repeat
end tell
return "none"
EOF
)
		[ "$r" = found ] && { echo "$2 $1"; return 0; }
		sleep 3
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
osascript -e 'tell application "Ground" to activate'
osascript -e 'tell application "System Events" to keystroke "k" using command down'; sleep 2
osascript -e 'tell application "System Events" to keystroke "Settings"'; sleep 2
osascript -e 'tell application "System Events" to key code 36'; sleep 4
shot updated-version
[ "$(version)" != "$from" ] && echo "UPDATED $from -> $(version)"
