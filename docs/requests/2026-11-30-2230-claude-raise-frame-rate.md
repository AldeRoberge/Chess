# Raise frame rate above 30 fps
- Agent: Claude
- Time: 2026-11-30 22:30 (local)
- Ask: Alex reports only about 30 fps on a powerful PC, mostly when dragging and moving nodes in the graph editor and when panning or zooming around them. Find what costs frames and fix the biggest causes.

## Tasks
- [x] Read the render loops (app step, world view, node editor frame)
- [x] Measure drag and pan in headless Chromium, counting layout-forcing reads
- [x] Cache pin offsets per node, cleared when the node changes size; cache node size for culling
- [x] Run check:ci and confirm the editor tests pass
- [x] Open PR with measured numbers and what was not measurable
