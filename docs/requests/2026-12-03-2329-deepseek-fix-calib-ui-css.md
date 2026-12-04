# Fix projector calibration dialog CSS contrast and layout

- Agent: DeepSeek
- Time: 2026-12-03 23:29 (local)
- Ask: Fix the broken projector calibration modal UI (dark text on dark background in light theme, and horizontal overflow clipping the 4th preview canvas).

## Tasks
- [x] Replace undefined `--panel` with `--ink-1` and add `box-sizing: border-box` and explicit text/preview styles in `src/style.css`
- [x] Verify build, commit, and push to origin/main
