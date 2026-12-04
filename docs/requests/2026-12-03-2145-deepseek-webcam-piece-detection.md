# Webcam can't reliably detect chess pieces
- Agent: DeepSeek (opencode)
- Time: 2026-12-03 21:45 (local)
- Ask: Investigate why the webcam-based board reader cannot reliably detect/recognize chess pieces, identify the root causes, then pull main, fix the problems and commit as I go.

## Tasks
- [x] Map the webcam -> board reading pipeline (capture, find board, sample squares, classify, stabilize).
- [x] Identify concrete failure modes and rank likely root causes.
- [x] Verify findings against tests / code paths (real fixture, synthetic rigs).
- [x] Pull latest `main` before changing anything.
- [x] Fix: the Board Reader averaged across a move because it reset on the previous (already averaged) reading; reset from a probe of the incoming frame instead.
- [x] Fix: auto-learn now accepts a start position whose piece colours are still undecided, and a reading turned 180°.
- [x] Fix: the motion probe compared single pixels, so sensor noise looked bigger than a moved piece (a move on rig A read 4.3 while a noisy still read 6.8). Compare block averages and count the changed blocks instead.
- [x] Add regression tests for all fixes (including an end-to-end "a move is read on the first moved picture" test).
- [x] Run typecheck and the full test suite; the only failures are the two known environment-only ones (no ElevenLabs key on this machine).
- [x] Remove the temporary probe tests and screenshot.
- [x] Commit and push only the files changed for this work.
- [x] Report the remaining known limits (aspect-ratio change, rotated manual corners, low default FPS).
