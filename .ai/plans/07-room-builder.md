# Build rooms from a floor plan

Add a room tool that turns a rectangular outline into a complete shell using existing scenery. A builder should be able to place a roofed cottage with one opening.

Start with `docs/humans/islands.md` and the shape resolution in `packages/formats/definitions.ts`. Keep the first version inside one square.

## Implementation

- Pick a floor, wall set, door opening and optional roof set by symbol. Provide a 289 timber preset only when its assets and shapes are available.
- Drag two corners, then click a wall segment for the opening. Compute edge and corner orientations, avoid duplicate corners and leave the entrance clear. Place roofs one plane above.
- Preview generated pieces separately from existing scenery. Highlight collisions, incompatible slopes, missing shapes and plane overflow. Block invalid placements. Preserve unrelated tile flags and spawns.
- Apply the entire shell in one undo step. Keep interactive door scripts and furnished interiors outside this feature.

## Acceptance checks

Build a 5×7 room in each orientation. Verify corner joins, roof coverage and a walkable entrance in Play. Test plane 3 with roof enabled, cancellation, undo and packing.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
