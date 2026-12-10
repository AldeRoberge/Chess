# Intuitive UI pass (9 items from the old/new review)
- **Agent:** claude (Sonnet 5.5)
- **Asked at:** 2026-12-10 10:20
- **Finished at:** 2026-12-10 11:05

## Asked
Build the 9 approved proposals from the old/new comparison (tmp/ux-review.html): camera card, labelled buttons, calmer top bar (rethought), moves empty state, clocks once, assistant key card, Performance under More, log empty state, shorter wizard.

## Plan
- [x] 1 camera card (`cameraProblem`, `.cam-card`)
- [x] 2 labelled buttons, icon first, Resign asks twice
- [x] 3 top bar: one status pill, readings in its menu, undo/redo/Pause hidden when unusable
- [x] 4-5 moves empty state, plain sync line, clocks only in player strips
- [x] 6-8 assistant key card, Performance under More (+ `#/performance` alias), log empty state
- [x] 9 wizard: build badge to footer, "3 of 12", "Next: <step>", shorter blurbs
- [x] checks pass; committed

## Decisions
- Top bar: kept the existing "healthy readings hide" idea but collapsed it into one pill (Ready or the worst problem by name).
- Performance tab button stays in the DOM (hidden) so tab indices and the profiler gate do not move.
- Table-board canvas no longer draws the projected clock and Bot Elo; the projector output is untouched.

## Files touched
src/app.ts, src/style.css, src/ui/{panels,playStatus,inputCamera,assistantKeyBox,assistant.css,route,wizard,wizardSteps}.ts and their tests.

## Changelog line
See CHANGELOG.md, 2026-12-10.

## Retro
- **Duration:** about 45 min.
- **Verified how:** tsc, vitest (src/ui, app, remote: 474 pass), one render of Game, Assistant, Log, wizard in the browser pane.
- **Wasted time on:** missing deps (node_modules was empty, ran `npm ci`).
- **Faster next time:** none.
- **Perfect?** no: camera card actions (Allow camera, Try again) not tested with a real webcam; World toggles not changed; Assistant "page: table" pill left as is.
