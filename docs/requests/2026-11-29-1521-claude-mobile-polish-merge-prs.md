# Polish mobile UX and merge PRs
- Agent: Claude
- Time: 2026-11-29 15:21 (UTC)
- Ask: Make sure every open PR is merged to main with CI green, then audit the app at phone sizes and fix layout, touch target, overflow, safe-area and readability problems.

## Tasks
- [x] List open PRs and CI state (no open PRs; main CI green)
- [x] Audit every screen/tab at 390x844 and 844x390
- [x] Fix mobile problems found: bigger tappable board (crop empty table margin), landscape icon rail + board-left layout, compact landscape wizard, wrapping projector rows, 16px fields (no iOS zoom), larger checkboxes and expand buttons
- [x] Typecheck, run touched tests, push to main, confirm CI green
