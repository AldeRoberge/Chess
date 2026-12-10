# Captured pieces panel in the Game tab
- **Agent:** claude (Opus 5.5)
- **Asked at:** 2026-12-08 19:34
- **Finished at:** 2026-12-08 19:43

## Asked
A compact, responsive panel in the Game tab showing the pieces each side captured, live, with the existing piece images.

## Plan
- [x] `CapturedPanel` fed from the move history, between the action bar and the move list
- [x] changelog line
- [x] checks for what was touched pass (Autobots commits and delivers)

## Decisions
- The panel replaces the small text glyphs in the player rows: one place for captures. The rows keep "to move".
- Captures come from the moves, not from counting the board: the old count showed a promoted pawn as captured.
- While looking back at an earlier move, the panel shows the captures up to that move, like the board.
- Fixed mid-grey strip behind the icons, so white and black pieces both show in either theme.
- No heading: "White took" / "Black took" says it, and the move list keeps more height.

## Files touched
- `src/ui/capturedPanel.ts`, `src/ui/capturedPanel.test.ts` (new)
- `src/ui/panels.ts`, `src/ui/pieceSets.ts`, `src/style.css`, `CHANGELOG.md`

## Changelog line
The Game tab has a panel beside the board showing the pieces each side has taken, drawn with your piece set. It follows the position you are looking at.

## Retro
- **Duration:** 9 minutes
- **Verified how:** typecheck, full vitest suite, headless Edge at 1280x800 (dark, light, tinted pieces), 375x812 and 812x375 with 24 captures.
- **Wasted time on:** missing deps: `node_modules` linked to an empty folder again; replaced the link with `npm ci` in the worktree.
- **Faster next time:** nothing
- **Perfect?** yes; the French changelog line should be read by a native speaker.
- **Follow-up:** none
