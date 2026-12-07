# iOS home screen name and icon
- Agent: Claude
- Time: 2026-12-07 04:59 (UTC)
- Ask: When the web app is added to the iPhone home screen it is named "Performance" with a "P" icon. Make it named "Chess" with a proper chess icon. Open a PR.

## Tasks
- [x] Read index.html, the touch-icon code and the existing icon assets
- [x] Set the home-screen title to "Chess" and add a web manifest with 192/512 icons
- [x] Generate 192 and 512 PNG icons (scripts/make-touch-icons.mjs)
- [x] Run typecheck, tests and a build; check the built index.html paths
- [x] Commit on claude/project-thread-n39dtn, push, open a draft PR
