# Show camera in color instead of grayscale
- Agent: Gemini
- Time: 2026-12-03 23:29 (local)
- Ask: Show the live camera in color rather than grayscale.

## Tasks
- [x] Add optional `rgba?: Uint8ClampedArray` to `GrayFrame` in `src/vision/types.ts`
- [x] Attach `rgba` from captured pixels in `src/plugins/sources.ts` (unless `bw` or `ir` is enabled)
- [x] Render `frame.rgba` when present in `src/plugins/shared.ts`, `src/ui/projectorCalibrationView.ts`, and `src/ui/tooltip.ts`
- [x] Run typecheck, tests, and `npm run build` (note: `src/ui/panels.ts` is mid-edit by another session, so `tsc --noEmit` was checked excluding `panels.ts` and `vite build` was skipped until `panels.ts` is ready)
