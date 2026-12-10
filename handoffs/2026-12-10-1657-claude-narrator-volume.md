# Narrator volume and mute in the Game tab
- **Agent:** claude (Opus 5.5)
- **Asked at:** 2026-12-10 16:57

## Asked
A volume slider and a mute toggle for the narrator in the Game tab, kept after a reload.

## Plan
- [x] `narrationMuted` on the mixer (already saved in `cx.mixer.v1`)
- [x] speech follows the mixer while a line plays; muted lines are not fetched
- [x] control under the game actions
- [x] changelog line, tests

## Decisions
- Reused the mixer's narration bus, so the Tools > Mixer slider and this one stay in step.
- Muting also silences the assistant's spoken replies: they already used the narration bus.

## Files touched
- `src/scene/mixer.ts`, `src/narrator/voice.ts`, `src/ui/narratorControl.ts`, `src/ui/panels.ts`, `src/ui/icons.ts`, `src/style.css`, tests

## Changelog line
Game tab: a Narrator button mutes the commentary, and a slider beside it sets its volume. Both are kept after a reload.
