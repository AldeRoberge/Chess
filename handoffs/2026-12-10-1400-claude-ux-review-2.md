# UX review 2 (browser walkthrough, 12 proposals, all built)
- **Agent:** claude (Sonnet 5.5)

## Asked
Use the app in the browser, find ways to make it more intuitive, old/new HTML (tmp/ux-review-2.html), email me; then "you decide" which to build.

## Plan
- [x] Review page built and emailed (12 proposals)
- [x] Built: 1 (click move opens the game when director is idle, "Play with the mouse"), 5 (sticky wizard Back/Next), 11 (Ctrl+wheel zoom in World preview), 12 (panel "More" -> "Options")
- [x] Second pass: 2 (Technical details fold), 3 (working count from camStatus), 4 (phone CSS), 6 (projector row), 7 (narration group), 8 (voice group), 9 (DMX URL only when on), 10 (Fix in <step>)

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
- **Perfect?** no: Room projector slider still says 0 while 3 outputs exist (count semantics unclear); pill still flips to "Running slowly" on slow machines; sticky footer slightly overlaps content at the bottom edge; real webcam untested.
