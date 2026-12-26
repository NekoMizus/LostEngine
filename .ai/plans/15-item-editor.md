# Design items and equipment

Implement a revision 289 item editor that combines inventory appearance, equipment slots, actions and bonuses. Let users duplicate an item without editing its original definition.

Use `scripts/skill_combat/configs/melee/2hswords.obj` in 289 Content as a reference. Read `packages/formats/records.ts` before changing repeated fields.

## Implementation

- Group inventory model, worn models and offsets, name, cost, weight, stackability, actions and worn slots. Preview each linked model separately. Keep unit suffixes and numeric offsets intact.
- Handle repeated `param` and numbered recolor pairs by source row. Check for missing models, duplicate slots, incompatible combinations and malformed values against the 289 packer.
- Show a concise difference from the original. Use existing item duplication and pack allocation. Preserve unrelated fields and provide raw source access.

## Acceptance checks

Duplicate a two-handed sword, change one attack bonus and retain both hand slots. Verify only the intended parameter changed, compile, place the new item and equip it in Play. Test invalid symbols and a canceled copy.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
