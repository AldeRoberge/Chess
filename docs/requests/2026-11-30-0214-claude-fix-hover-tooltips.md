# Fix annoying hover tooltips
- Agent: Claude
- Time: 2026-11-30 02:14 (UTC)
- Ask: Hover tooltips are often useless and annoying, appearing on top of open dropdowns and menus. Make them stay out of the way.

## Tasks
- [x] Never show a card while a menu, dropdown or context menu is open; hide an open card when one opens
- [x] Drop cards that only repeat the visible label (and the "button"/"toggle" kind pills)
- [x] Generic fallback cards only for icon-only buttons (their aria-label)
- [x] Longer hover delay (380 ms to 650 ms)
- [x] Tests, type-check, commit and push to main
- [x] Follow-up: fix the failing e2e test on main ("hover-selects Stockfish 500"): it expected a seat greeting, but the narrator now stays quiet until the first move
