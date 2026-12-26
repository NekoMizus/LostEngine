# Review Content changes in Git

Add a read-only Git Changes view for the open Content project. Help a designer distinguish unsaved editor work from saved files, staged changes and committed history.

Follow `docs/ai/desktop-api.md`. Resolve the repository from the selected Content root, which may be different from LostEngine’s own checkout.

## Implementation

- Run fixed Git status, diff and log operations in the worker using argument arrays, bounded output and no external diff tools. Limit results to the open project. Support nested project paths and unusual filenames.
- Separate staged, unstaged and untracked files. Show a selected text diff, a binary summary or a deletion notice. Jump to known map and script files through the normal draft gate.
- Refresh after save and on demand. Leave staging, commits, pushes and branch operations to existing Git workflows. Explain missing Git, a new repository and detached HEAD without blocking editing.

## Acceptance checks

Use a disposable repository with a staged and unstaged edit to the same file, a rename and an untracked map. Verify correct grouping and that the index, branch and working tree remain unchanged.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
