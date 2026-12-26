# Create RuneScript files

Add New script to Assets → Source files. Let the user choose an existing folder under Content’s `scripts/`, enter a filename and begin editing an unsaved `.rs2` file.

Start in `packages/editors/source.tsx` and `packages/core/project.ts`. The workspace currently reads and updates indexed files only. Extend the typed desktop API with explicit create semantics.

## Implementation

- Provide blank and named procedure templates using the active project’s syntax. Validate the name separately from the folder. Reject unsupported extensions, links, traversal, reserved names and existing targets.
- Reuse draft tracking, close confirmation and diff review. Show the whole file as an addition. Cancel and discard must create nothing.
- At save, revalidate the destination in the worker, create exclusively and register the new path in search and the source list. Support including this operation in a reviewed multi-file batch with rollback.

## Acceptance checks

Create and compile a simple procedure in a 289 copy. Find it by symbol, reopen and edit it. Race the save with an external file creation and verify the other file and editor draft survive.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
