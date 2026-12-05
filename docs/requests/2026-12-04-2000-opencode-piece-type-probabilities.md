# Richer per-square readings: piece-type probabilities through fusion

- Agent: DeepSeek
- Time: 2026-12-04 20:00 (local)
- Ask: Brightness Reader and Neural Board Reader should say more than one percentage for a square, e.g. "75% this is a knight, 30% it is a black knight", and those opinions should be used by Multi-Camera Fusion.

## Tasks
- [x] Added the shared 13-class layout (`CLASS_NAMES`) and optional `types` to `SquareObs` and `BoardBelief`
- [x] Brightness Reader emits a class distribution from its occupancy/colour belief (type left open within the colour)
- [x] Neural Board Reader's existing 13-class probabilities now flow through Camera Reading
- [x] Multi-Camera Fusion mixes type opinions per colour in log space and rescales them to the fused occupancy/colour
- [x] Blend Readings keeps its mixed type opinions lined up with the blended colour
- [x] Turned cameras have their class probabilities flipped with their squares
- [x] Temporal Stabilizer carries types through, lined up with the latched occupancy/colour
- [x] Hover cards show the top piece classes, or "not distinguishable" for a flat prior
- [x] Fusion preview reports whether any camera reads piece types
- [x] Tests for typed fusion, turned types, untyped cameras, the brightness reading, and hover rows
- [x] Type-check and targeted suites pass; full suite has only the pre-existing editor/wizard/projected-frame failures
