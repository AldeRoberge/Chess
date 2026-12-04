# Study handoff files and implement what's missing
- Agent: Gemini
- Time: 2026-12-03 23:55 (local)
- Ask: Study the handoff files in the repository and implement what is missing.

## Tasks
- [x] Locate and read all handoff files (`HANDOFF.md`)
- [x] Identify what is already implemented vs. what is missing (items 2, 4, 5, 6, 7, 9 already landed; `check:ci` had 6 failing tests and `worker/index.ts` lacked `Cache-Control: no-cache` for HTML assets)
- [x] Implement the missing fixes (`src/ui/wizard.ts` safe `ch?.close?.()`, `src/setup/setup.test.ts` & `src/assistant/assistant.test.ts` updated for ElevenLabs default, `src/ui/panels.test.ts` updated for 12-dot projector calibration, `worker/index.ts` `no-cache` for HTML)
- [ ] Verify with `npm run check:ci` and commit staged changes
