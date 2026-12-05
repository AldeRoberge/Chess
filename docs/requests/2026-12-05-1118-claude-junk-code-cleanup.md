# Audit and clean up junk code, plan first
- Agent: Claude
- Time: 2026-12-05 11:18 (local)
- Ask: Search the Chess repo for junk or useless code, unused files, assets, dependencies and stale docs. Write a plan grouped by risk first, then remove the safe items, commit to main as I go, and report what was removed.

## Tasks
- [x] Log request and inspect repo state (clean tree, on main)
- [x] Audit unused source files, exports, assets, dependencies and stale docs
- [x] Post the plan in the thread, grouped by risk
- [x] Remove the safe items, run typecheck and tests
- [x] Commit to main (staged by name), pull and push, report what was removed

## Follow-up (coordinator relay, same ask)
- [x] Remove orphaned openArucoPrintSheet (src/vision/aruco.ts) and createSettledDotIO (src/mapping/dotCalibration.ts)
- [x] Trim HANDOFF.md to open items only (kept the file)
- [x] Typecheck passes; projectedBoardDetect timing test is failing and not in touched code (left alone per coordinator)
- [ ] Commit to main, pull first, push
- Skipped: the ~235 exports-only-used-internally pass (coordinator said later)
