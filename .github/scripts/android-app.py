"""Updates Ground in an Android emulator and uses its phone drawers (android-app.yml).

Use: python3 android-app.py old.apk new.apk out-folder

Everything goes through adb, as a finger and a screen reader would: names are
read from the accessibility tree, touches go in as Android's own input. Each
step leaves a picture and the tree it saw in the out folder.
"""

import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

APP = "ai.amajor.ground"
PAGE = "Kept after the update"
OLD, NEW, OUT = sys.argv[1], sys.argv[2], Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)


def adb(*args, check=True, raw=False):
    done = subprocess.run(["adb", *args], capture_output=True, timeout=180)
    if check and done.returncode:
        raise RuntimeError(f"adb {args}: {done.stderr.decode()} {done.stdout.decode()}")
    return done.stdout if raw else done.stdout.decode(errors="replace").strip()


def shell(command, check=True):
    return adb("shell", command, check=check)


def say(text):
    print(f"[{time.strftime('%H:%M:%S')}] {text}", flush=True)


class Node:
    def __init__(self, item):
        self.name = item.get("text") or item.get("content-desc") or ""
        self.kind = item.get("class", "").rsplit(".", 1)[-1]
        self.package = item.get("package", "")
        self.left, self.top, self.right, self.bottom = map(
            int, re.findall(r"-?\d+", item.get("bounds", "[0,0][0,0]"))
        )

    @property
    def middle(self):
        return (self.left + self.right) // 2, (self.top + self.bottom) // 2

    @property
    def seen(self):
        return self.right > self.left and self.bottom > self.top


def tree():
    """What is on the screen, tried again while it still moves."""
    for _ in range(8):
        shell("rm -f /sdcard/tree.xml", check=False)
        shell("uiautomator dump /sdcard/tree.xml", check=False)
        text = adb("exec-out", "cat", "/sdcard/tree.xml", check=False)
        if text.startswith("<?xml"):
            root = ET.fromstring(text)
            return [node for node in map(Node, root.iter("node")) if node.seen], text
        time.sleep(1)
    raise RuntimeError("The screen could not be read")


def shot(name):
    (OUT / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p", raw=True))
    try:
        nodes, _ = tree()
        lines = [
            f"{n.kind} [{n.left},{n.top}][{n.right},{n.bottom}] {n.name}" for n in nodes
        ]
        (OUT / f"{name}.txt").write_text("\n".join(lines), encoding="utf-8")
    except RuntimeError as problem:
        say(f"{name}: {problem}")


def matches(nodes, name, exact=True):
    return [
        n
        for n in nodes
        if n.package == APP and (n.name == name if exact else name in n.name)
    ]


def find(name, exact=True, wait=40, last=True):
    """The node with this name. The last one is the one on top."""
    until = time.time() + wait
    while True:
        found = matches(tree()[0], name, exact)
        if found:
            return found[-1 if last else 0]
        if time.time() > until:
            raise RuntimeError(f"Not on the screen: {name}")
        time.sleep(1)


def tap(name, **how):
    node = find(name, **how)
    shell("input tap {} {}".format(*node.middle))
    say(f"tap: {name}")
    time.sleep(1.2)
    return node


def drag(start, end, ms):
    shell(f"input swipe {start[0]} {start[1]} {end[0]} {end[1]} {ms}")
    time.sleep(1.5)


def start():
    shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
    find("Open pages", wait=120)
    time.sleep(3)


def version():
    return re.search(r"versionName=(\S+)", shell(f"dumpsys package {APP}")).group(1)


def handle():
    """The top edge of the drawer's handle, or None when no drawer is open."""
    found = matches(tree()[0], "Full height")
    return found[-1] if found else None


def expect(what, ok):
    say(f"{'ok' if ok else 'FAILED'}: {what}")
    if not ok:
        raise RuntimeError(what)


WIDTH, HEIGHT = map(int, re.findall(r"(\d+)x(\d+)", shell("wm size"))[-1])


def share(node):
    return (HEIGHT - node.top) / HEIGHT


def update():
    adb("install", OLD)
    before = version()
    start()
    shot("01-old-start")
    tap("Open pages")
    shot("02-old-pages")
    tap("New page")
    time.sleep(2)
    shot("03-old-new-page")
    shell("input text '{}'".format(PAGE.replace(" ", "%s")))
    time.sleep(1)
    shell("input keyevent 66")
    shell("input text 'Written%sin%sthe%solder%sapp'")
    time.sleep(4)
    shot("04-old-page-written")
    shell(f"am force-stop {APP}")
    adb("install", "-r", NEW)
    after = version()
    say(f"updated from {before} to {after}")
    expect("the newer version is installed", before != after or OLD == NEW)
    start()
    shot("05-new-start")
    tap("Open pages")
    find(PAGE)
    shot("06-new-pages")
    tap(PAGE)
    find("Written in the older app", exact=False)
    shot("07-new-page-kept")
    say("ok: the page from the older version is still there, with its text")


def drawers(theme):
    shell(f"cmd uimode night {'yes' if theme == 'dark' else 'no'}")
    shell(f"am force-stop {APP}")
    start()
    middle = WIDTH // 2

    tap("Open pages")
    tap("Search")
    time.sleep(1.5)
    shot(f"{theme}-search-keyboard")
    shell("input keyevent 111")
    time.sleep(1.5)
    shot(f"{theme}-search")
    shell("input keyevent 4")
    time.sleep(1.5)
    shot(f"{theme}-after-back")

    shell(f"am force-stop {APP}")
    start()
    tap("Open pages")
    half = handle()
    expect("the pages drawer has a handle", half is not None)
    say(f"{theme}: opens at {share(half):.0%} of the screen")
    shot(f"{theme}-pages-half")
    drag((middle, half.top + 500), (middle, half.top - 400), 700)
    full = handle()
    shot(f"{theme}-pages-full")
    expect("still open after the pull up", full is not None)
    say(f"{theme}: pulled up to {share(full):.0%} of the screen")
    expect("a pull up makes it taller", full.top < half.top - 300)
    shell("input tap {} {}".format(*full.middle))
    time.sleep(1.5)
    again = handle()
    expect("a tap on the handle goes back to half", again and abs(again.top - half.top) < 12)
    shell("input tap {} {}".format(*again.middle))
    time.sleep(1.5)
    again = handle()
    expect("a second tap goes to full", again and abs(again.top - full.top) < 12)
    drag((middle, full.top + 20), (middle, half.top + 20), 900)
    again = handle()
    expect("pulled down it rests at half", again and abs(again.top - half.top) < 12)
    drag((middle, half.top + 20), (middle, HEIGHT - 200), 250)
    expect("a flick down closes it", handle() is None)
    shot(f"{theme}-closed")

    tap("Page actions")
    shot(f"{theme}-page-actions")
    menu = handle()
    say(f"{theme}: page actions at {share(menu):.0%}" if menu else f"{theme}: page actions, no handle")


failed = []
try:
    shell("settings put global window_animation_scale 1", check=False)
    say(shell("dumpsys package com.google.android.webview | grep -m1 versionName", check=False))
    for name, step in (
        ("update", update),
        ("drawers, light", lambda: drawers("light")),
        ("drawers, dark", lambda: drawers("dark")),
    ):
        try:
            step()
        except RuntimeError as problem:
            say(f"FAILED {name}: {problem}")
            shot(f"failed-{name.replace(', ', '-')}")
            failed.append(name)
finally:
    (OUT / "logcat.txt").write_text(
        adb("logcat", "-d", "-t", "4000", check=False), encoding="utf-8"
    )
sys.exit(1 if failed else 0)
