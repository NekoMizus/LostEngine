# Read Content Git changes

`packages/core/git.ts` · `packages/editors/git.tsx` · [Desktop API](desktop-api.md) · [Walkthrough](../humans/projects.md#compare-saved-changes-in-git)

- `gitChanges()` returns `{branch, initial, files, commits}` for the active workspace. Each file has `{group, status, file, previous?}`. Groups are `Staged`, `Unstaged` and `Untracked`. One path can appear twice. Renames retain both paths. Commits carry abbreviated hash, date and subject.
- Worker invokes Git with fixed argument arrays, workspace cwd, literal pathspecs, a 2 MiB output bound per call and ten-second timeout. Disable optional locks, pagers, external diff, text conversion, filesystem monitors and clean filters. No staging, committing, fetching or branch writes.
- Parse `status --porcelain=v2 --branch --untracked-files=all -z -- .` using fixed field counts and NUL delimiters. Remove the exact `rev-parse --show-prefix` for nested folders. Read up to 20 commits with `log` scoped to `.`. Handle initial repositories without a log, detached HEAD and unavailable Git.
- `gitDiff(entry)` re-queries status by group and relative path. Use `diff --cached` for staged and `diff` for unstaged. Return `{text, notice?}`. Summarize binary or deleted files. Read only regular untracked files within the project, with a 1 MiB preview limit. Display at most 4,000 lines.
- Refresh on panel mount and user request. Show [unsaved state](state.md) separately. `jumpToChange` uses `ready()`, then `go` or `source` for known files. For example, stage a map, edit it again on disk and expect a separate comparison in each tracked group.
