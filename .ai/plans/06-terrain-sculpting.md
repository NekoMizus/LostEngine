# Sculpt larger landscapes

Extend Sculpt terrain with larger brushes and continuous ground heights across known square boundaries. A hill centered on a seam should look the same as one centered inside a square.

Build on [multi-square drafts](01-multi-square-drafts.md). Read `packages/core/sculpt.ts`, `packages/core/height.ts` and `tests/island.test.ts` for procedural heights and existing water protections.

## Implementation

- Add 15×15 and 31×31 brushes with square or circular coverage. Show the affected corners and optional linear falloff for Raise and Lower. Keep existing presets unchanged.
- Address each corner once by world coordinate. Sample an immutable neighborhood for Smooth. Convert procedural heights using the existing height rules before applying a delta.
- Keep plane 0, water protections and fishing access checks. Reject missing required neighbors before applying. Preview every affected square and commit one stroke to history.

## Acceptance checks

Test a flat seam, a four-square summit, a stroke that doubles back and a protected pool. Compare packed heights after reload, verify single-step undo and inspect for cracks at different zoom levels.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
