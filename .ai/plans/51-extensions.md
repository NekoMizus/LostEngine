# Install declarative editor extensions

Create a small extension system for adding definition inspector layouts. Allow a designer to install a local package that groups existing NPC or item fields into a named panel.

Inspect `packages/editors/source.tsx` and `packages/formats/records.ts`. Reuse the editor’s existing input controls, validation and save path.

## Implementation

- Define a versioned JSON manifest with a stable ID, display name, compatible revisions, target kind and ordered groups of existing fields. Include one working example for NPC stats.
- Use a desktop file picker and worker validation. Copy accepted manifests into editor user data. Reject duplicate IDs, unsupported versions, unknown controls and oversized input. Never execute scripts from manifests or Content.
- Provide enable, disable and remove actions. Keep standard Fields and Source accessible if an extension fails. Apply edits through the same draft, repeated-row handling and review.

## Acceptance checks

Install the example, change one stat and verify a minimal diff. Restart, disable and remove it. Test malformed JSON, an incompatible revision and a missing field without losing a draft.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
