# Screenshots

One job builds the web app as a static export, serves it, creates content through the app the way a user would, and captures each scene at 1440x900 and 390x844 in light and dark.

```bash
bash scripts/shots/run.sh all > shots.log 2>&1
bash scripts/shots/pull.sh shots.log shots
```

- On GitHub, run the Screenshots workflow by hand with `all` or a comma list of scene names; four jobs share them, and the pictures are in its `screenshots-1` to `screenshots-4` artifacts. With `base` it shoots a running site, such as the live app, instead of a build.
- `run.sh [scenes]` installs, builds `apps/web`, installs Chromium, serves `apps/web/out` with `serve.ts` and runs `shoot.ts`. Pass `all` or a comma list of scene names. It runs on Linux; a fresh machine also needs Chromium's system libraries (`bunx playwright install-deps chromium`).
- `scenes.ts` holds the seed step (pages typed in through the UI) and the scenes. Add a scene there to shoot a new screen.
- `drawers.ts` holds the phone drawer and the touch gestures, driven with a real finger; each scene prints the heights and speeds it measured.
- `shoot.ts` prints each PNG as base64 between `@@SHOT-BEGIN <name>.png` and `@@SHOT-END <name>.png` lines, so the job can run on a remote machine and send everything back in its log.
- `SHOTS_DESKTOP=1600x1000` shoots the desktop variants at that size instead of 1440x900; the file names carry the width. The landing page set (issue #41) is `SHOTS_DESKTOP=1600x1000 bash scripts/shots/run.sh ask-ai,notion-import,file-view,db-board,editor`, kept in `docs/assets/shots/` as `<scene>-<desktop|phone>-<light|dark>.png`. The Ask AI answer in `ask-ai` is mocked in Playwright: no AI provider is called.
- `pull.sh <log> <dir>` decodes them into `<scene>-<1440|390>-<light|dark>.png`. It only runs `base64 -d`, no build.
