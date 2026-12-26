# Connect travel destinations

Add a 289 route editor for two-way NPC travel between existing squares. Build a crossing independent of the generated island’s reserved Port Sarim berth.

Read `packages/core/island-content.ts` and `docs/ai/islands.md` for linked map edits and allocation. Reuse their batch review pattern.

## Implementation

- Pick a travel NPC tile and adjacent arrival tile at each end. Show coordinates and plane, verify symbols, check blocked or occupied destinations and flag uncertain collision.
- Configure route name, members restriction and optional coin cost. Create unique handlers and NPC definitions. Check access and payment before moving a player. Leave unrelated ferrymen untouched.
- Combine endpoint edits by filename when both ends share a square. Review definitions, pack entries, scripts and spawns together. Keep the draft recoverable after a conflict.

## Acceptance checks

Travel both ways after compilation. Test insufficient funds, restricted access, duplicate names and overlapping endpoints. Confirm a second route and Codexia can coexist. Verify a stale destination file prevents the whole batch.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
