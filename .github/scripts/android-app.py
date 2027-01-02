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
SECOND = "Opened second"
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


def drawer(name):
    """The drawer with this name, or None when it is not open."""
    found = [n for n in matches(tree()[0], name) if n.kind == "Dialog"]
    return found[-1] if found else None


def expect(what, ok):
    say(f"{'ok' if ok else 'FAILED'}: {what}")
    if not ok:
        raise RuntimeError(what)


WIDTH, HEIGHT = map(int, re.findall(r"(\d+)x(\d+)", shell("wm size"))[-1])


# The handle's middle, this far under the drawer's top edge (12 px at 2.625).
GRIP = 30


def share(node):
    """How much of the app's own area the drawer takes."""
    page = next(n for n in tree()[0] if n.kind == "WebView")
    return (page.bottom - node.top) / (page.bottom - page.top)


def update():
    adb("root")
    adb("wait-for-device")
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
    # The page gets its file name from the title first.
    time.sleep(3)
    shell("input text 'Written%sin%sthe%solder%sapp'")
    find("Written in the older app", exact=False)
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


def press_handle(panel):
    shell(f"input tap {WIDTH // 2} {panel.top + GRIP}")
    time.sleep(1.5)


def keyboard():
    """Whether the on-screen keyboard is up."""
    return "mInputShown=true" in shell("dumpsys input_method | grep mInputShown", check=False)


def back():
    shell("input keyevent 4")
    time.sleep(1.5)


def in_app():
    return any(n.package == APP for n in tree()[0])


def near(panel, other):
    return panel is not None and abs(panel.top - other.top) < 12


def soon(holds, wait=15):
    """Whether it comes true in a while: a busy emulator shows a move seconds late."""
    end = time.time() + wait
    while not holds():
        if time.time() > end:
            return False
        time.sleep(0.5)
    return True


def page_file():
    """The page's file in the app's own storage, which the emulator lets root read."""
    return shell(f"find /data/data/{APP} /data/media/0/Android/data/{APP} -name '{PAGE}.md' 2>/dev/null", check=False).splitlines()[0]


def more_pages():
    shell(f"am force-stop {APP}")
    file = page_file()
    folder = file.rsplit("/", 1)[0]
    shell(f"for n in $(seq 11 40); do cp -a '{file}' \"{folder}/Note $n.md\"; done")


def fewer_pages():
    shell(f"am force-stop {APP}")
    folder = page_file().rsplit("/", 1)[0]
    shell(f"rm -f '{folder}'/Note\\ [1-4][0-9].md")
    # A page to go to and back from. Copied first, so it belongs to the app.
    shell(f"cp -a '{folder}/{PAGE}.md' '{folder}/{SECOND}.md'")
    shell(f"echo 'Words of the other page' > '{folder}/{SECOND}.md'")


def drawers(theme):
    shell(f"cmd uimode night {'yes' if theme == 'dark' else 'no'}")
    # Also without the long list, when a run before this one stopped halfway.
    fewer_pages()
    start()
    middle = WIDTH // 2

    # A short drawer keeps its own height, and a held row opens its menu.
    tap("Open pages")
    short = drawer("Pages")
    expect("the pages drawer is open", short is not None)
    shot(f"{theme}-pages")
    drag((middle, short.top + GRIP), (middle, short.top - 500), 700)
    expect("a short drawer does not grow", near(drawer("Pages"), short))
    row = find(PAGE)
    shell("input swipe {0} {1} {0} {1} 900".format(*row.middle))
    time.sleep(1.5)
    find("Move to trash")
    shot(f"{theme}-hold-menu")
    say("ok: holding a page opens its menu")

    # Search over the real keyboard, and pulled up without it.
    shell(f"am force-stop {APP}")
    start()
    tap("Open pages")
    tap("Search")
    # An emulator short of memory ends its keyboard, and has it back after 30 s.
    up = soon(keyboard, wait=45)
    shot(f"{theme}-search-keyboard")
    expect("search opens the keyboard", up)
    # Twice, so it is back at the height it had.
    press_handle(drawer("Search"))
    press_handle(drawer("Search"))
    expect("a tap on the handle keeps the keyboard open", keyboard())
    shell("input keyevent 111")
    time.sleep(1.5)
    half = drawer("Search")
    expect("search is open without the keyboard", half is not None)
    drag((middle, half.top + 700), (middle, half.top - 200), 700)
    shot(f"{theme}-search-full")
    full = drawer("Search")
    expect("search pulls up", full is not None and full.top < half.top - 300)
    press_handle(full)
    shot(f"{theme}-search-handle")
    expect("the handle changes its height", soon(lambda: not near(drawer("Search"), full)))
    expect("the handle does not bring the keyboard back", not keyboard())

    # A long list of pages: half, full, half, closed.
    more_pages()
    start()
    tap("Open pages")
    half = drawer("Pages")
    expect("the long pages drawer is open", half is not None)
    say(f"{theme}: a long drawer opens at {share(half):.0%}")
    shot(f"{theme}-long-half")
    drag((middle, half.top + 700), (middle, half.top - 200), 700)
    full = drawer("Pages")
    shot(f"{theme}-long-full")
    expect("still open after the pull up", full is not None)
    say(f"{theme}: pulled up to {share(full):.0%}")
    expect("a pull up makes it taller", full.top < half.top - 300)
    press_handle(full)
    expect("a tap on the handle goes back to half", soon(lambda: near(drawer("Pages"), half)))
    press_handle(half)
    expect("a second tap goes to full", soon(lambda: near(drawer("Pages"), full)))
    drag((middle, full.top + GRIP), (middle, half.top + GRIP), 900)
    expect("pulled down it rests at half", soon(lambda: near(drawer("Pages"), half)))
    drag((middle, half.top + GRIP), (middle, HEIGHT - 250), 200)
    expect("a flick down closes it", soon(lambda: drawer("Pages") is None))
    shot(f"{theme}-closed")
    fewer_pages()
    start()

    tap("Page actions")
    shot(f"{theme}-page-actions")
    find("Export")

    back()
    expect("Back closes the page actions", in_app() and not matches(tree()[0], "Export"))
    tap("Open pages")
    shell("input swipe {0} {1} {0} {1} 900".format(*find(PAGE).middle))
    time.sleep(1.5)
    find("Move to trash")
    back()
    expect("Back closes the menu on top", not matches(tree()[0], "Move to trash"))
    expect("and leaves the drawer below it", drawer("Pages") is not None)
    back()
    expect("Back closes that drawer", in_app() and drawer("Pages") is None)

    # Without a drawer Back goes to the page before, and out of the app from the first one.
    tap("Open pages")
    tap(SECOND)
    find("Words of the other page", exact=False)
    back()
    find("Written in the older app", exact=False)
    say("ok: Back goes to the page before")
    for _ in range(4):
        back()
        if not in_app():
            break
    expect("Back leaves the app from the first page", not in_app())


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
        except (RuntimeError, IndexError) as problem:
            say(f"FAILED {name}: {problem}")
            at = f"failed-{name.replace(', ', '-')}"
            # First the log: the phone keeps only the newest lines.
            (OUT / f"{at}-logcat.txt").write_text(
                adb("logcat", "-d", "-t", "4000", check=False), encoding="utf-8"
            )
            shot(at)
            failed.append(name)
finally:
    (OUT / "logcat.txt").write_text(
        adb("logcat", "-d", "-t", "4000", check=False), encoding="utf-8"
    )
sys.exit(1 if failed else 0)
