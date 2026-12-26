# Test quest stages

Add a quest state panel to a local revision 289 playtest. Help writers reproduce a dialogue branch without replaying the entire quest.

Use `cookquest` from Content’s `scripts/quests/quest_cook/` as the first supported variable. Inspect its persistent declaration, completion checks and journal update behavior.

## Implementation

- Define explicit stage presets backed by verified quest variables and constants. Display the selected player, current values and a proposed before-and-after comparison. Show unresolved dependencies.
- Apply changes to the selected test player through the child process using normal runtime setters. Record a session snapshot for restore. Recheck player identity and current values before each change.
- Refresh the journal through supported game logic or explain when reopening it is needed. Changing a stage must never automatically grant items or XP. Explain which unrelated world effects remain.

## Acceptance checks

Move between unstarted, active and completed states, verify dialogue and journal behavior and restore the original stage. Test changed values, a disconnected player and a missing variable. Verify Content and other players remain unchanged.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
