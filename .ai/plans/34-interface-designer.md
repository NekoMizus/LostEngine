# Lay out game interfaces

Build a visual layout editor for revision 289 `.if` sources. Give designers a canvas and component tree alongside the raw text.

Start with `scripts/shop/interfaces/shop_template.if` in Content and the local Engine’s `tools/pack/interface/`. Reuse the existing definition field parser for line-preserving edits.

## Implementation

- Resolve parent bounds and draw supported graphic, rectangle and text components in client coordinates. Use labeled outlines for unsupported types, missing sprites and runtime text.
- Select through the tree or canvas. Support drag, resize, keyboard nudges, snapping and numeric X, Y, width and height. Show clipping relative to the parent.
- Write only the changed fields. Keep IDs, section order, scripts and `pack/interface.order` stable. Warn about invalid dimensions and parent cycles. Offer undo and raw source.

## Acceptance checks

Move a shop graphic by four pixels and reopen the interface. Verify its sibling and parent coordinates are unchanged. Test nested offsets, a missing image, cancellation and a 289 compile and shop visit.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
