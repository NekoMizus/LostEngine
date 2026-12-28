# Working on LostEngine

These instructions apply throughout the repository. Run commands from the repository root.

## Before making changes

- Check the current branch, upstream and working tree. Preserve unrelated changes, including staged work.
- Read the relevant code, tests and [editor and build guide](docs/guide.md). Follow existing TypeScript, React and Prettier conventions.
- Use the [AI reference index](docs/ai/index.md) to load only the API and format pages relevant to the task.
- Keep changes focused. Reuse existing dependencies where practical and avoid unrelated refactoring. Change the application version only when requested.
- Respect package boundaries. Route editor file operations through the preload API and desktop worker. Preserve supported LostCity revisions and file formats unless asked to change them.

## Testing and cleanup

- On Linux, always launch the editor with `npm start -- --class=Codex`. Use `launchStudio` from `tests/desktop.ts` for desktop tests and pass `--class=Codex` to any new or temporary Electron launcher. This keeps editor and player windows on the `codex` i3 workspace.
- Create a unique directory under `.ai/tmp/` for each task that needs scratch space. Keep temporary scripts, fixtures, logs, screenshots and experiments there. Set `TMPDIR` to its absolute path for tests and direct Playwright output to a subdirectory with `npm run test:desktop -- --output="$TMPDIR/results"`.
- Test writes against disposable copies of Content. Treat the checkouts in `.ai/LostCity/` as read-only test inputs. Never clean up the parent `.ai/` directory.
- Add permanent tests in `tests/` for new behavior and reproducible bugs where practical. Run `npm run check` and `npm test` for code changes. Run the desktop suite for changes affecting editor workflows or desktop integration.
- For visual changes, launch the editor and inspect the affected screens. For documentation-only changes, verify the relevant links, commands and paths.
- Before finishing, stop processes you started and remove your task's temporary directory, even if checks failed. Leave other tasks' files intact. Never commit scratch files or generated output.

## Documentation

- For every new feature, update `docs/` in the same commit. Explain what the feature does, how it works, how to use it and any relevant limitations. Include a short example or steps with an expected result.
- For improvements and bug fixes, use judgment. Update the guide when workflows, controls, defaults or compatibility change. Always correct instructions made inaccurate by the change.
- Update the [human guide](docs/humans/index.md) for user workflows and the [AI reference](docs/ai/index.md) for changed contracts, commands and formats. Keep AI pages concise and specific to one task.
- Link new pages from their section index and its toctree. Keep [the editor and build guide](docs/guide.md) current. Follow its strict site build instructions when changing documentation. Keep `README.md` brief and update it when setup, first use or navigation changes.

## Commit and push

- Investigate failed checks. Fix failures caused by your changes and rerun the affected checks before pushing. Report unrelated failures or unavailable checks and proceed with the push.
- Review the diff and commit only the task's changes, including relevant tests and documentation. Use a descriptive commit message beginning with `codex:`.
- After every completed implementation, automatically push the current branch to its upstream, including when working on `main`. If no upstream exists, push to the same branch name on `origin` and set the upstream. Do not ask for routine confirmation.
- Never force-push. Verify that the remote branch contains the commit. If the push remains blocked, report the local commit and the reason.
- In the final response, summarize the changes, checks run, documentation updates and any remaining issues. Include the commit hash, branch and push result.
