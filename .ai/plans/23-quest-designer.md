# Build a staged quest

Create a revision 289 quest designer for a simple item delivery quest. Let the user pick an NPC, required items, stage dialogue, a journal description and one reward.

Study `scripts/quests/quest_cook/` in Content for persistent state, dialogue and journal conventions. Use [script creation](13-new-source-file.md) for new sources.

## Implementation

- Model three states, unstarted, active and complete. Preview transitions and validate item counts, rewards, NPC action ownership and unique symbols.
- Allocate a persistent variable and any required pack entries through the worker. Generate bounded RuneScript sections and journal text. Require an available journal slot or explicitly offer a dialogue-only quest.
- Check requirements and reward space before consuming items. Guard completion against repeat claims. Show every changed source and ID in one review with conflict checks and rollback.

## Acceptance checks

Compile and test refusal, acceptance, logout and resume, missing items, full inventory, successful delivery and a second conversation. Verify a single reward. Simulate a conflicting script save and confirm no partial registration.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
