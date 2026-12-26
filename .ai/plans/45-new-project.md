# Create a project from Content

Add File → New project with a guided workflow for copying an existing local LostCity Content template. Help new users begin editing without overwriting the original.

Start with `apps/desktop/main.ts` for folder selection and `packages/core/project.ts` for project validation. Reuse the source roots understood by `packages/packer/full.ts`.

## Implementation

- Ask for a template, project name and destination parent. Show detected revision, map count, estimated size and integration availability. Resolve pending drafts before switching.
- Use a worker to copy required Content directories and license notices into a temporary sibling. Reject links and overlapping paths. Exclude Git history, local settings, build outputs and credentials.
- Open the staged copy as a workspace and validate its maps. Publish to a previously unused folder and remember it only after success. On error or cancel clean up the operation’s own files.

## Acceptance checks

Create a project from a local 289 example, edit a tile and verify the template is unchanged. Test missing inputs, nested destinations, existing folders, cancellation and restart. Keep the prior project usable after failure.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
