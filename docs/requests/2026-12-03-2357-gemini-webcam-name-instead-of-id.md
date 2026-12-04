# Show webcam name instead of device/node ID in calibration camera selector
- Agent: Gemini
- Time: 2026-12-03 23:57 (local)
- Ask: Use the human-readable name of the webcam instead of its node/device ID in the projector calibration camera selector.

## Tasks
- [x] Update `src/ui/panels.ts` to resolve the webcam's human-readable name (`state.dev` / enumerated `MediaDeviceInfo.label` / non-hash device string) instead of raw `params.device` hex ID.
- [x] Update `src/ui/projectorCalibrationView.ts` to display the webcam's name (`c.label`) instead of `${c.id} · ${rawId}` in the dropdown and status bar.
- [x] Run tests, `tsc --noEmit`, and `vite build`.
