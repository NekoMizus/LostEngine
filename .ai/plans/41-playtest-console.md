# Control a local test world

Add a developer console inside LostEngine for a currently running, explicitly enabled 289 playtest. Make routine setup possible without changing Content or exposing a network console.

Extend the child connection owned by `apps/desktop/playtest.ts`. Keep the client window sandboxed and route requests only from the editor through typed desktop methods.

## Implementation

- Provide help, player selection, teleport to a selected tile, give an item and restore health. Use catalog completion, integer bounds and an explicit target. Show a short result history per session.
- Validate again inside the child. Apply supported actions through normal game APIs at a tick boundary. Report missing players, blocked destinations and insufficient space without partial changes.
- Keep the command set fixed. Exclude arbitrary script execution, shell access and remote worlds. Explain that test actions may persist in that build’s player save.

## Acceptance checks

Teleport to a valid tile, give an item and verify the inventory. Test malformed commands, stale player handles, a full inventory and a stopped child. Confirm disabled mode rejects every action.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
