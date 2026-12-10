# UX review 2 (browser walkthrough, 12 proposals, 4 built)
- **Agent:** claude (Sonnet 5.5)

## Asked
Use the app in the browser, find ways to make it more intuitive, old/new HTML (tmp/ux-review-2.html), email me; then "you decide" which to build.

## Plan
- [x] Review page built and emailed (12 proposals)
- [x] Built: 1 (click move opens the game when director is idle, "Play with the mouse"), 5 (sticky wizard Back/Next), 11 (Ctrl+wheel zoom in World preview), 12 (panel "More" -> "Options")
- [ ] Not built: 2 status pill stats, 3 Cameras "online" vs signal, 4 phone overflow, 6-10 wizard step redesigns

## Decisions
- Chose the small, root-cause fixes; the rest need plumbing (real camera signal in the wizard) or visual design review.
- Committed on the current branch (google-sign-in-gate), not main: the tree was on that branch.

## Files touched
src/ui/panels.ts (+test), src/app.ts (+test), src/ui/worldPreview.ts, src/ui/setup-wizard/navigation.css, CHANGELOG.md.

## Changelog line
See CHANGELOG.md, 2026-12-10.

## Retro
- **Duration:** about 1 h.
- **Verified how:** tsc; vitest app, panels, wizard, worldPreview (141 pass + new panels test); browser pane: e2-e4 by mouse played, wizard footer pinned.
- **Wasted time on:** screenshots in a batch were dropped on errors.
- **Faster next time:** none.
- **Perfect?** no: items 2, 3, 4, 6-10 open; sticky footer slightly overlaps content at the bottom edge; real webcam untested.
