# Edit weighted loot drops

Create a visual editor for the common 289 RuneScript drop pattern that draws one random integer and tests increasing thresholds.

Inspect `scripts/drop tables/scripts/barbarian.rs2` and `bear.rs2` in Content. Some drops always occur, while others use independent rolls or nested procedures.

## Implementation

- Recognize one bounded roll with literal thresholds and simple item grants. Track source spans. Show guaranteed rewards, unresolved branches and independent rolls separately.
- Display the integer range, weight, quantity and exact probability per branch, including any unassigned outcome. Keep the total roll size fixed. Validate nonnegative weights, ordering and item references.
- Update only the supported thresholds and item arguments. If unsupported control flow affects the roll, offer a linked read-only breakdown and raw source. Keep death handling and special drops untouched.

## Acceptance checks

For a synthetic 128-way roll, enumerate all inputs before and after moving two outcomes between items. Check the totals, final fallback, formatting and unchanged surrounding code. Compile the edited example and test a script with no random roll.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
