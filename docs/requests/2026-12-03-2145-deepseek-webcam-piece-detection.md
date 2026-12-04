# Webcam can't reliably detect chess pieces
- Agent: DeepSeek (opencode)
- Time: 2026-12-03 21:45 (local)
- Ask: Investigate why the webcam-based board reader cannot reliably detect/recognize chess pieces, identify the root causes, then pull main, fix the problems and commit as I go.

## Tasks
- [x] Map the webcam -> board reading pipeline (capture, find board, sample squares, classify, stabilize).
- [x] Identify concrete failure modes and rank likely root causes.
- [x] Verify findings against tests / code paths (real fixture, synthetic rigs).
- [x] Pull latest `main` before changing anything.
- [x] Fix: the Board Reader averaged across a move because it reset on the previous (already averaged) reading; reset from a sparse probe of the incoming frame instead.
- [x] Fix: auto-learn now accepts a start position whose piece colours are still undecided, and a reading turned 180°.
- [x] Add regression tests for both fixes.
- [x] Run typecheck and the vision/plugin tests.
- [x] Remove the temporary probe test and screenshot.
- [x] Commit only the files changed for this work.
- [ ] Report the remaining known limits (aspect-ratio change, rotated manual corners, low default FPS).
