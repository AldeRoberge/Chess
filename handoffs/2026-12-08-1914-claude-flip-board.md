# Flip Board button turns the 3D view
- **Agent:** claude (Opus 5.5)
- **Asked at:** 2026-12-08 19:14
- **Finished at:** 2026-12-08 19:27

## Asked
A "Flip Board" button in the Game tab that turns the 3D board 180 degrees and survives a reload.

## Plan
- [x] label the existing icon-only flip button, let the action row wrap
- [x] make `WorldView` follow the flip setting
- [x] changelog line
- [x] checks for what was touched pass (Autobots commits and delivers)

## Decisions
- Reused the saved `display.flip` setting (`cx.prefs.v1`), which already flipped the 2D board, so both views always agree.
- The camera turns around the board's vertical axis, not the board: projector and calibration geometry use real-world coordinates.
- The saved 3D camera is stored unflipped, so flipping while the 3D view is closed still works.

## Files touched
- `src/ui/panels.ts`, `src/style.css`, `src/world/view.ts`
- `src/ui/panels.test.ts`, `src/world/world.test.ts`
- `CHANGELOG.md` (new)

## Changelog line
The Game tab has a labelled Flip Board button, and it now turns the 3D view around too. Your choice is kept after a reload.

## Retro
- **Duration:** 13 minutes
- **Verified how:** typecheck, full vitest suite, headless Edge screenshots (desktop: Game and World, before, after and after reload), button positions measured at 375 px.
- **Wasted time on:** missing deps: `node_modules` linked to an empty folder; a failed `cd` then ran `npm i` in the worktree (package files put back).
- **Faster next time:** run `npm ci` in the worktree first, and chain `cd` with `&&`.
- **Perfect?** yes; light theme not looked at (no colours changed).
- **Follow-up:** none
