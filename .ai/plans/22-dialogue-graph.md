# Write branching NPC dialogue

Implement a 289 dialogue graph editor for a small, explicitly supported subset of RuneScript. Let writers make a two-choice NPC conversation and try both endings before compiling.

Study `scripts/areas/area_alkharid/scripts/gem_trader.rs2` in Content. Reuse [script creation](13-new-source-file.md) for new conversations or select an existing supported handler.

## Implementation

- Provide NPC speech, player speech, two or three choices, jump and end nodes. Store stable label names. Generate deterministic script text with escaped dialogue and valid character expressions.
- Show missing links, duplicate handlers, unreachable labels and cycles without an exit. Preserve unsupported statements as locked sections. Fall back to source view when boundaries are unclear.
- Offer a clickable conversation preview with restart and choice history. Review only changed script sections. Keep arbitrary conditions and reward logic outside this initial graph.

## Acceptance checks

Create a greeting with accept and decline paths. Save, reopen, compare the same links and exercise both paths in Play. Test quoted text, dangling choices and a conditional script that must remain intact.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
