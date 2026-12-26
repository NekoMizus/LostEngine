# Generate natural terrain patches

Add a seeded landscape tool for dressing an existing area with floor variations and scenery. Preserve hand-built paths and landmarks while filling open ground.

Start from `packages/core/island.ts` for deterministic generation and `packages/renderer/assets.ts` for scenery footprint behavior. Share pure placement logic with core where needed.

## Implementation

- Choose a ground-plane rectangle, seed, weighted floor palette, scenery palette, density and minimum spacing. Include a forest example using available project symbols.
- Build a mask excluding water, blocked tiles, existing overlays, placements, spawns and user-marked clearings. Respect rotated footprints and the square boundary. Never alter elevation.
- Use stable coordinate ordering and bounded candidate sampling. Show accepted and skipped counts with reasons. Preview only until Apply and make the result one undo step.

## Acceptance checks

Generate the same patch twice and compare results. Change the seed, check spacing and ensure a path and a fishing bank remain clear. Verify an entirely protected area produces no change. Save and reopen a mixed patch.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
