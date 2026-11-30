# Remove remaining 30 fps limits
- Agent: Claude
- Time: 2026-11-30 23:24 (UTC)
- Ask: Alex still sees about 30 fps on a powerful PC, mostly when dragging or panning nodes. Find and remove the remaining 30 fps caps, check the other frame costs, add a frame counter if useful, run check:ci, and merge once CI is green.

## Tasks
- [x] Read the render loops (app step, table board, 3D view, node editor)
- [x] Remove the 33 ms board heartbeat cap (now one 60 Hz frame)
- [x] Remove the 33 ms gate on the 3D scene post (now 15 ms, so 60 Hz)
- [x] Stop the performance advisor suggesting a 30 fps cap
- [x] Run check:ci
- [x] Open a draft PR (#11), wait for green CI, squash merge (merged as 897061e)
