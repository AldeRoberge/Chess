# Fix node timings overflowing node cards
- Agent: Claude
- Time: 2026-11-30 02:14 (UTC)
- Ask: The node timing readout (bar, sparkline, avg/p95/max text) at the bottom of node cards runs past the card's right edge; keep it inside the card at every width.

## Tasks
- [x] Find the cause (sparkline canvas had an inline 120px width inside a 60px grid column)
- [x] Size the sparkline from CSS so it shrinks with the card (max 120px, at most 40% of the row), and clip the timing strip
- [x] Check at 380, 240 and 160 px card widths
- [x] Typecheck and commit
