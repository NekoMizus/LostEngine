# Save and reuse prefabs

Add a project-specific Prefabs tab where a builder can save a selection as a named design, reopen the editor and stamp it repeatedly.

Use [area selection](04-area-selection.md) for capture and placement. Reuse its layer choices, orientation math and validation. Read `docs/ai/desktop-api.md` before adding persistence.

## Implementation

- Store versioned records in editor user data keyed by project and revision. Keep relative coordinates, symbols, layers and a pivot. Resolve symbols against the current catalog at placement time.
- Provide search, rename, duplicate and confirmed deletion. Show dimensions, included layers and a small top-down preview. Explain missing assets and disable placement until resolved.
- Reuse the paste preview, bracket rotation and Escape. Stamp independent map data with one undo per click. Later edits to the library must leave placed copies unchanged.

## Acceptance checks

Save a cottage, restart and place two rotated copies. Delete the preset and verify both survive save and reload. Test a renamed symbol, corrupt record, duplicate name and isolation between projects.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
