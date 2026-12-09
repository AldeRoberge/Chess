# Unmerged branch triage (thread 1 of 3)

Remote `main` (7bd5317, "working calibration") is the source of truth. There are no open PRs. The 37 unmerged remote branches were sorted oldest first by last commit. This thread took positions 1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34 and 37.

## Decision: keep none, drop all 13

| Pos | Branch | Result | Reason |
|---|---|---|---|
| 1 | claude/wonderful-clarke-ham5tm | Dropped | Stale fork. Predates main's calibration work. Missing `src/mapping/boardProjection.ts`. Merging would delete about 40k lines of main. |
| 4 | claude/zealous-curie-gg8ge0 | Dropped | Same stale-fork pattern. About 33k lines deleted against main. |
| 7 | claude/funny-ramanujan-ilzzbh | Dropped | Same stale-fork pattern. About 33k lines deleted. |
| 10 | claude/peaceful-hamilton-73elvi | Dropped | Same stale-fork pattern. About 30k lines deleted. |
| 13 | claude/great-mayer-ntjy9h | Dropped | Same stale-fork pattern. About 30k lines deleted. |
| 16 | claude/project-thread-gibkrh | Dropped | Same stale-fork pattern. About 24k lines deleted. |
| 19 | claude/keen-bohr-sh9pfj | Dropped | Same stale-fork pattern. About 22k lines deleted. |
| 22 | claude/project-thread-9ivh9a | Dropped | Predates main's calibration. About 14k lines deleted. Its rendering-speed ideas are already in main (for example PR #5). |
| 25 | claude/project-thread-ugozk7 | Dropped | Stale. About 13k lines deleted. Mobile polish superseded by main. |
| 28 | claude/project-thread-9pym3h | Dropped | Stale. About 12.5k lines deleted. Its sparkline work was superseded. |
| 31 | claude/project-thread-qpz8pw | Dropped | Duplicate. Its "cache pin offsets / redraw only on change" change is already in main via PR #5 and PR #10. |
| 34 | claude/project-thread-0scf86 | Dropped | Duplicate. Same change as PR #10 (merged), which is `31b50ed` on main. |
| 37 | claude/tracker-yacht-sync | Dropped | Already in main via PR #13 ("stream tracked games to YACHT"). No unique commits. |

## Method
- `git cherry` and `git diff origin/main <branch> -- src` were used to compare each branch with main.
- Every branch tip except the newest ones lacks main's calibration files. Merging would have deleted working calibration.
- No branch was merged, so there were no conflicts to resolve, and main was not changed. Nothing was force-pushed or deleted.

## Not covered
- Alex's local uncommitted work on the desktop (`desktop-psqg6v8`) was not inspected. No folder is connected to this thread. Triage that tree on the desktop, not by merging these branches.
- The remote branches of threads 2 and 3 (positions 2, 3, 5, 6, ...) are handled by those threads.
