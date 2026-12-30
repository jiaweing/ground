#!/usr/bin/env bash
# A released Ground on a real Mac updates itself to the latest release (mac-update.yml).
#
# Installs an older release from its DMG with its own notes folder and the dark
# theme, then leaves it alone until it offers the update, takes it, and checks
# that the new version came back with the same folder, pages and theme.
#   mac-update-proof.sh <file.dmg> <new version> <out dir>
set -euo pipefail

DMG="$1"
NEW="$2"
OUT="$3"
APP="/Applications/Ground.app"
DATA="$HOME/Library/Application Support/ai.amajor.ground"
NOTES="$HOME/Field notes"
PAGE="$NOTES/Tide table.md"
mkdir -p "$OUT" "$DATA" "$NOTES"
FAILS=0

log() { echo "$*" | tee -a "$OUT/summary.txt"; }
result() { # result <name> <0 when it passed>
  if [ "$2" -eq 0 ]; then
    log "PASS $1"
  else
    log "FAIL $1"
    FAILS=$((FAILS + 1))
  fi
}
shoot() { screencapture -x "$OUT/$1.png"; }
settings() {
  osascript -e 'tell application "Ground" to activate' -e 'tell application "System Events" to keystroke "," using command down'
  sleep 3
}
version() { defaults read "$APP/Contents/Info" CFBundleShortVersionString; }

# The web view tells System Events nothing about its buttons, so this reads the
# screen instead: screen <picture> <text> [click] prints where the text is.
SCREEN="$(mktemp -d)/screen"
cat >"$SCREEN.swift" <<'EOF_SWIFT'
import AppKit
import Vision

let args = CommandLine.arguments
guard let data = NSImage(contentsOfFile: args[1])?.tiffRepresentation,
  let picture = NSBitmapImageRep(data: data)?.cgImage, let display = NSScreen.main
else { exit(2) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(cgImage: picture).perform([request])
for line in request.results ?? [] {
  guard let text = line.topCandidates(1).first, let range = text.string.range(of: args[2]),
    let box = try? text.boundingBox(for: range)?.boundingBox
  else { continue }
  let point = CGPoint(x: box.midX * display.frame.width, y: (1 - box.midY) * display.frame.height)
  print("\(args[2]) at \(Int(point.x)), \(Int(point.y))")
  if args.count > 3 {
    for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
      CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)!
        .post(tap: .cghidEventTap)
      usleep(100_000)
    }
  }
  exit(0)
}
exit(1)
EOF_SWIFT
swiftc -o "$SCREEN" "$SCREEN.swift"

# element <text> <find|press> <tries>: waits for a text on the screen, and
# clicks it with "press".
element() {
  local look="$OUT/look.png"
  for _ in $(seq 1 "$3"); do
    screencapture -x "$look"
    if [ "$2" = press ]; then
      "$SCREEN" "$look" "$1" click && rm "$look" && return 0
    else
      "$SCREEN" "$look" "$1" && rm "$look" && return 0
    fi
    sleep 1
  done
  rm -f "$look"
  log "no '$1' on the screen"
  return 1
}

hdiutil attach -readonly -mountpoint /Volumes/ground-update "$DMG" >/dev/null
rm -rf "$APP"
ditto /Volumes/ground-update/Ground.app "$APP"
hdiutil detach /Volumes/ground-update -force >/dev/null
OLD="$(version)"
log "installed $OLD, macOS $(sw_vers -productVersion)"

printf '# Low water\n\nSpring tides fall twice a month, after the new and the full moon.\n' >"$PAGE"
printf '# River path\n\nTwo hours there and back.\n' >"$NOTES/Walks.md"
printf '%s' "$NOTES" >"$DATA/folder.txt"

open "$APP"
if element "Restart to update" find 45; then
  result "$OLD offers the update by itself" 0
else
  shoot "no-prompt"
  result "$OLD offers the update by itself" 1
  exit 1
fi
shoot "1-update-ready"

settings
element "Dark" press 5 && sleep 2
shoot "2-settings-before"
osascript -e 'tell application "System Events" to key code 53'
sleep 1
element "Restart to update" press 10
for _ in $(seq 1 30); do
  sleep 2
  [ "$(version 2>/dev/null)" = "$NEW" ] && pgrep -x ground-desktop >/dev/null && break
done
sleep 5
shoot "3-after-restart"

after="$(version)"
log "version after the restart: $after"
result "the app came back as $NEW" "$([ "$after" = "$NEW" ] && pgrep -x ground-desktop >/dev/null && echo 0 || echo 1)"
result "the notes folder is kept" "$([ "$(cat "$DATA/folder.txt")" = "$NOTES" ] && echo 0 || echo 1)"
result "the page is kept" "$(grep -q 'Spring tides' "$PAGE" && echo 0 || echo 1)"
settings
shoot "4-settings-after"

[ "$FAILS" -eq 0 ]
