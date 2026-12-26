# Edit shop inventories

Add a shop editor under Assets for 289 inventories with stock. A designer should be able to add a product and see when it will return after selling out.

Compare `scripts/areas/area_alkharid/configs/alkharid.inv` in Content with `tools/pack/config/codecs/inv.ts` in Engine. A third stock value represents a restock interval in ticks.

## Implementation

- Show numbered slots, gaps, capacity, shared scope, restock settings and item links. Add, reorder or clear entries without silently compacting empty slots.
- Edit symbol, count and optional rate. Validate slot bounds, duplicate indices and encoded ranges. Explain omitted or zero rates using runtime behavior.
- Link to matching shopkeepers and pricing scripts. Show the item’s base cost separately from a dynamic sale price. Preserve unrelated inventories in the same file.

## Acceptance checks

Open `scimitarshop`, change a count and rate, and add a valid item. Compile, trade and verify restocking using a short test interval. Reject a slot beyond capacity. Test a sparse inventory and a no-change round trip.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
