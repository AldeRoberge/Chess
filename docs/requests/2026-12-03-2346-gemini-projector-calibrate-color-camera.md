# Show color in projector calibrate camera input
- Agent: Gemini
- Time: 2026-12-03 23:46 (local)
- Ask: Change 'Camera input (live, grayscale)' in the projector calibrate page to show color.

## Tasks
- [x] Verify `src/ui/projectorCalibrationView.ts`, `src/plugins/sources.ts`, and `src/ui/wizard.ts` attach and render `frame.rgba` in color.
- [x] Confirm the outdated `"Camera input (live, grayscale)"` label is no longer present.
