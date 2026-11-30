# Port calibration to the modular chain
- Agent: Claude
- Time: 2026-11-30 22:20 (UTC)
- Ask: On PR #7, port Calibrate to the modular chain, make auto-calibration work with it, turn the Brightness Reader back on as a fallback, and keep check:ci passing. Alex said "you decide" on the two open questions.

## Tasks
- [x] Brightness Reader on by default in the chain (fallback while the neural model loads)
- [x] Calibrate reads the chain's Brightness Reader (sampler and flattened picture), with the old Board Reader still supported
- [x] Auto-calibration: Flatten Board already runs the suggest-when-lost hook (autoFind); left as is
- [x] Restore the HUD test assertions for board and camera readings
- [x] Run check:ci (1299 passed, type-check and build clean)
- [ ] Push to PR #7 and confirm CI
