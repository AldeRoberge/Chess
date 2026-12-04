# Fix webcam piece detection and projector calibration

- Agent: DeepSeek
- Time: 2026-12-03 23:05 (local)
- Ask: Fix webcam chess piece detection (quality/motion/hand propagation, stabilizer low-fidelity guard) and projector calibration (adaptive square detection, morphological closing, sub-pixel refinement, real projector dimensions and pose propagation), add regression tests, verify typecheck/tests/build, commit and push to origin/main.

## Tasks
- [x] Add quality/motion/handSquares fields and readingFromProbs meta
- [x] Compute flatten quality, motion, handSquares and proactive AutoAligner
- [x] Forward detection metadata through neural nodes and mask
- [x] Tighten BoardCache defaults and guard stabilizer on low fidelity
- [x] Make square detection adaptive, close mask, refine quad, relax filters, spread patterns
- [x] Relax settled-capture thresholds
- [x] Propagate projector size through store, pose, grid, channel, output page and world output
- [x] Use projector size in WorldPanel calibration and save it
- [x] Add regression tests
- [x] Run typecheck, Vitest suites and production build
- [x] Commit and push to origin/main
