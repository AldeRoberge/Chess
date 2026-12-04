# Move wall-L, wall-R, table settings above 3D render in World
- Agent: Gemini
- Time: 2026-12-03 23:10 (local)
- Ask: Move the wall-L, wall-R, and table projector settings in the World panel above the 3D render canvas.

## Tasks
- [x] Inspect `WorldView` in `src/ui/panels.ts`
- [x] Move the projector rig settings (`rows` / `rig-row` for wall-L, wall-R, table) above the 3D render canvas (`this.cv`)
- [x] Run typecheck and `panels.test.ts` to verify
