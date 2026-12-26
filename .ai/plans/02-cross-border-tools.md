# Paint and move across square boundaries

Implement continuous floor, collision and scenery tools across existing map edges. A road drawn through four squares should take one drag and one undo.

Requires [multi-square drafts](01-multi-square-drafts.md). Inspect `stroke` and `arrange` in `packages/core/tools.ts` plus the pointer handlers in `packages/editors/world.tsx`.

## Implementation

- Interpolate and deduplicate brush cells in world coordinates. Resolve their owning squares before converting to local coordinates. Use the placement anchor for large scenery.
- Preload affected squares, highlight missing destinations and block commit until every required square is ready. Cancel pending work on Escape or project change.
- For moves, snapshot original rows before removing or adding anything. Preserve stacked placements, rotations and level offsets. Validate all changes before replacing any draft.
- Keep sculpting separate because it modifies shared corners. Invalidate neighboring viewport chunks using the existing changed-region logic.

## Acceptance checks

Drag a 3×3 brush across a four-square junction. Check exact cells, one undo and packed results. Move a rotated group across X 63 to 64. A missing square or invalid flag must leave every source unchanged.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
