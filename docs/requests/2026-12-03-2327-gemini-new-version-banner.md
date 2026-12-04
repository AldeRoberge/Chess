# Build "You can test new version" preview banner
- Agent: Gemini
- Time: 2026-12-03 23:27 (local)
- Ask: Build a small floating banner/tool in the preview server that notifies "You can test new version" with a reload action when a new build finishes.

## Tasks
- [x] Update `previewReloadPlugin()` in `vite.config.ts` to show a floating "You can test new version" banner with Reload and Dismiss buttons when a new build completes
- [x] Run `npm run build` and verify
