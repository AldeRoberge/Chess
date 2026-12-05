# Audit and clean up junk code, plan first
- Agent: Claude
- Time: 2026-12-05 11:18 (local)
- Ask: Search the Chess repo for junk or useless code, unused files, assets, dependencies and stale docs. Write a plan grouped by risk first, then remove the safe items, commit to main as I go, and report what was removed.

## Tasks
- [x] Log request and inspect repo state (clean tree, on main)
- [x] Audit unused source files, exports, assets, dependencies and stale docs
- [x] Post the plan in the thread, grouped by risk
- [x] Remove the safe items, run typecheck and tests
- [ ] Commit to main (staged by name), pull and push, report what was removed
