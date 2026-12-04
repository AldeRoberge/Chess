# Explain / set up separate work & test instances to avoid live HMR reloads while editing
- Agent: Gemini
- Time: 2026-12-03 23:20 (local)
- Ask: User asks if we can work in a separate copy/instance so their running app doesn't keep hot-reloading during edits, and only reload when ready to test.

## Tasks
- [x] Inspect `vite.config.ts` and worktree setup
- [x] Explain how to run two separate instances (or preview vs dev / worktree) and how we can trigger reload only when ready
