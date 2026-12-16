#!/usr/bin/env bash
# The released macOS app on a real Mac (mac-app.yml).
#
# Installs Ground from its DMG, opens it, scrolls a page under the title bar
# and photographs the window in light and dark mode. Then it drags the window
# by the bar and minimizes it with its yellow button.
#   mac-app-shots.sh <file.dmg> <out dir>
set -euo pipefail

DMG="$1"
OUT="$2"
APP="/Applications/Ground.app"
PROCESS='first process whose bundle identifier is "ai.amajor.ground"'
X=60
Y=60
WIDTH=900
HEIGHT=600
mkdir -p "$OUT"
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
window() { osascript -e "tell application \"System Events\" to tell ($PROCESS) to $1"; }

POINTER="$(mktemp -d)/pointer"
cat >"$POINTER.swift" <<'EOF_SWIFT'
import CoreGraphics
import Foundation

// pointer scroll x y points | drag x y dx dy | click x y
let args = CommandLine.arguments
let n = args.dropFirst(2).map { Double($0)! }
let start = CGPoint(x: n[0], y: n[1])

func mouse(_ type: CGEventType, _ point: CGPoint) {
  CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)!
    .post(tap: .cghidEventTap)
  usleep(40_000)
}

mouse(.mouseMoved, start)
usleep(300_000)
switch args[1] {
case "scroll":
  var left = Int32(n[2])
  while left > 0 {
    let step = min(left, 40)
    CGEvent(
      scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: -step, wheel2: 0, wheel3: 0)!
      .post(tap: .cghidEventTap)
    usleep(16_000)
    left -= step
  }
case "drag":
  mouse(.leftMouseDown, start)
  for i in 1...12 {
    let part = Double(i) / 12
    mouse(.leftMouseDragged, CGPoint(x: start.x + n[2] * part, y: start.y + n[3] * part))
  }
  mouse(.leftMouseUp, CGPoint(x: start.x + n[2], y: start.y + n[3]))
default:
  mouse(.leftMouseDown, start)
  mouse(.leftMouseUp, start)
}
EOF_SWIFT
swiftc -o "$POINTER" "$POINTER.swift"

log "DMG $(basename "$DMG"), macOS $(sw_vers -productVersion)"
hdiutil attach -readonly -mountpoint /Volumes/ground-shots "$DMG" >/dev/null
ditto /Volumes/ground-shots/Ground.app "$APP"
hdiutil detach /Volumes/ground-shots -force >/dev/null
log "installed $(defaults read "$APP/Contents/Info" CFBundleShortVersionString)"

dark_mode() { # dark_mode <true|false>
  osascript -e "tell application \"System Events\" to tell appearance preferences to set dark mode to $1"
  sleep 3
}

shoot() { # shoot <name>
  screencapture -x -R "$X,$Y,$WIDTH,$HEIGHT" "$OUT/$1.png"
}

for theme in light dark; do
  dark_mode "$([ "$theme" = dark ] && echo true || echo false)"
  open "$APP"
  sleep 12
  window 'set frontmost to true'
  window "set position of window 1 to {$X, $Y}"
  window "set size of window 1 to {$WIDTH, $HEIGHT}"
  sleep 2
  shoot "$theme-top"
  for step in 1 2 3; do
    "$POINTER" scroll $((X + 560)) $((Y + 400)) 90
    sleep 1
    shoot "$theme-scrolled-$step"
  done
  if [ "$theme" = light ]; then
    osascript -e 'tell application "Ground" to quit' || true
    sleep 3
  fi
done

before="$(window 'get position of window 1')"
"$POINTER" drag $((X + 560)) $((Y + 22)) 80 50
sleep 1
after="$(window 'get position of window 1')"
log "window moved from $before to $after"
moved=1
[ "$before" != "$after" ] && moved=0
result "dragging the bar moves the window" "$moved"

IFS=', ' read -r x y <<<"$after"
"$POINTER" click $((x + 42)) $((y + 22))
sleep 2
small="$(window 'get value of attribute "AXMinimized" of window 1')"
minimized=1
[ "$small" = true ] && minimized=0
result "the yellow button minimizes the window" "$minimized"
screencapture -x "$OUT/screen-end.png"

[ "$FAILS" -eq 0 ]
