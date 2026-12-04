# Keep port 5555 stable without hot reload
- Agent: Gemini
- Time: 2026-12-03 23:33 (local)
- Ask: The user says the plan was that port 5555 is stable (not hot reloaded), whereas right now it is being hot reloaded. Investigate what is running on 5555 and how dev/preview/hmr are configured, and fix it so 5555 is stable without HMR.

## Tasks
- [x] Inspect what is currently running on port 5555 and how `vite.config.ts`, `package.json`, and launch/start scripts are configured
- [x] Determine why port 5555 is hot reloading and fix the configuration / running server
- [x] Verify port 5555 serves the stable build without hot reloading
