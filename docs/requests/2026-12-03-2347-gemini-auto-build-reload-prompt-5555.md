# Auto-build and show reload prompt on 5555 stable instance
- Agent: Gemini
- Time: 2026-12-03 23:47 (local)
- Ask: Make the 5555 stable preview instance build automatically on source changes and show "Do you want to reload, theres new changes" instead of hot-reloading.

## Tasks
- [x] Update `previewReloadPlugin()` in `vite.config.ts` to watch `src/` and `index.html`, run a debounced `vite build` automatically without overlapping, and update the banner text to `"Do you want to reload, theres new changes"`.
- [x] Run `vite build` to verify the bundle builds cleanly.
- [x] Check if port 5555 is currently running and restart it so the updated plugin is active.
