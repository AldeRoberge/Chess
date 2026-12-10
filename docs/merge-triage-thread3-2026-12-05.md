# Unmerged branch triage (thread 3 of 3)

Remote `main` (7bd5317, "working calibration") is the source of truth. No PRs are open. After a full fetch (`git fetch --unshallow`), 40 remote branches besides main were listed, oldest first by last commit. This thread took positions 3, 6, 9, ... 39, the same list thread 1 used (positions 1, 4, 7, ...).

## Decision: keep none, drop all 13

| Pos | Branch | Result | Reason |
|---|---|---|---|
| 3 | claude/funny-rubin-vc5co4 | Dropped | Fully contained in main (ancestor). Nothing to merge. |
| 6 | claude/chess-ui-design-audit-dbnltc | Dropped | Fully contained in main. |
| 9 | claude/gallant-wright-ctm8jz | Dropped | Fully contained in main. |
| 12 | claude/compassionate-ride-p7deiz | Dropped | Fully contained in main. |
| 15 | claude/project-thread-djlrhh | Dropped | Fully contained in main. |
| 18 | claude/project-thread-jk21cl | Dropped | Fully contained in main. |
| 21 | claude/wizardly-keller-ujtx53 | Dropped | Fully contained in main. |
| 24 | claude/project-thread-98c0yh | Dropped | Fully contained in main. |
| 27 | claude/project-thread-qienjh | Dropped | Fully contained in main. |
| 30 | claude/project-thread-gw4ujc | Dropped | Fully contained in main. |
| 33 | claude/project-thread-qpz8pw | Dropped | PR #5 merged. Its redraw-on-change and pin-offset cache are in main (`src/ui/panels.ts`, `src/ui/editor.ts`). |
| 36 | claude/project-thread-0scf86 | Dropped | PR #10 merged. Its pin-offset and size cache is in main (`src/ui/editor.ts`). Checked by a subagent and confirmed. |
| 39 | claude/tracker-yacht-sync | Dropped | PR #13 merged. Main has a newer YACHT streaming version (clock-aware `observeTrackResult`, `moverClock`). Its only extra is removing the stockfish plugin, which main keeps. |

## Method
- `git merge-base --is-ancestor origin/<branch> origin/main` was run for each branch. Ten are ancestors of main.
- For the three with merged PRs, unique commits were compared with main's source files.
- Nothing was merged, so there were no conflicts to resolve. Main was not changed and nothing was force-pushed or deleted.

## Note for the other threads
Positions 2, 5, 8, ... and 1, 4, 7, ... are handled by threads 2 and 1. Thread 1 drops its branches for the same reason: they are stale forks or duplicates of merged PRs.
