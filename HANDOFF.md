# Handoff (updated 2026-12-05)

For the next AI continuing this project. Git history has the detail of what already landed, so this file only lists what is still open.

Owner: Alex. Hardware: a single webcam. Standing rules: use sensible defaults, don't ask unless dangerous; commit small, pull first, push to `main`; keep CI green. Run the long test suite on GitHub CI, not locally. See `CLAUDE.md` (shared working tree: never reset/stash/clean, stage only your own files).

## Still open
1. **CI/deploy**: Alex says changes don't show on their phone (alderoberge.com/chess). Check the latest GitHub Actions runs and the deploy job. Known failing tests: findBoard x2, e2e "overexposed" and "three cameras", app.test.ts, and an old type error in worker/bridge.ts. Check phone caching and the service worker.
2. **Join code**: confirm it is very visible on desktop (big badge, Phone ribbon button with the code, QR and link).
3. **Portrait mode**: confirm it is simplified, iconified, horizontally scrollable, with smooth node-map pan and zoom.
4. **Auto-start calibration** with a "Calibration in progress..." window when board confidence is very low. Verify it works.
5. **Alignment page**: confirm black piece icons are readable and corner colours are consistent.
6. **Perf ideas not done**: redraw the Game board only when it changes; cache node-view wire end positions (measured every 400 ms); Move Tracker pair-of-moves spikes up to 190 ms.
7. **Simplified view** should fit with no scrolling. Landscape phone (844x390) still scrolls a little.
8. **Phone remote**: play a full game end to end on a real phone. Never done.
9. **Move detection**: frame differences, plausible-move reasoning, and explaining red squares in the UI are partly done. Verify with the real webcam.

Check `git log` before starting. Some items may have landed since.
