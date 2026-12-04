# Set up stable preview instance that only reloads on build
- Agent: Gemini
- Time: 2026-12-03 23:23 (local)
- Ask: Set up a stable built preview instance for the user to run so edits don't hot-reload it until we rebuild when ready for testing.

## Tasks
- [x] Check `vite.config.ts`, `package.json`, and `remotePlugin` preview support
- [x] Add `preview` script and `preview` server config (port 5555, host true) plus auto-reload-on-build support in `vite.config.ts` / `index.html` or plugin if needed
- [x] Verify `npm run build` and `npm run preview` work cleanly
