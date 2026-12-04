# Continuously auto-build dist/chess during preview
- Agent: Gemini
- Time: 2026-12-03 23:54 (local)
- Ask: Make builds continuously happen automatically.

## Tasks
- [ ] Replace ad-hoc `fs.watch` + `spawn("npx", ["vite", "build"])` in `vite.config.ts` with persistent `vite build --watch` managed by `previewReloadPlugin()`
- [ ] Restart `vite preview` on port 5555 and verify continuous watch-build starts cleanly and serves on 5555
