# Custom skills · 289

`packages/core/{gameplay,create-skill,skill-script,design}.ts` · [Walkthrough](../humans/gameplay.md#create-a-custom-skill) · [Review transaction](gameplay.md#review-and-save)

```ts
type Skill = Extract<Gameplay, { kind: 'skill' }>
const skill: Skill = {
  kind: 'skill', name: 'Surveying', symbol: 'surveying',
  points: [{ x: 3221, z: 3218, level: 0 }],
  thresholds: [0, 10, 20, 35, 50],
  training: 'Survey', xp: 10, ticks: 3,
  advanced: 'Triangulate', advancedXp: 30, unlock: 3,
}
const review = await window.studio.previewGameplay(skill)
```

- `newGameplay('skill')` starts with these values and no points. Require one open tile without bridge displacement. Reject four blocked sides and warn if access is uncertain. Apply `designName` to the display name. `symbol` matches `^[a-z][a-z0-9_]{0,23}$`. Prefix it with `skill_` for filenames, loc and helper names. Treat action labels as case-insensitively distinct, 1–16 ASCII letters, spaces or hyphens, starting with a letter, no trailing spaces. Reserve Hidden, Progress, Examine, Walk here and Cancel.
- Require 2–99 strictly increasing integer XP totals starting at 0. The last is the cap. Positive totals and both awards fit 1–2147483647. Use 1–100 ticks and an unlock level from 2 to the number of levels. `skillProgress(skill, 20)` returns level 3, `unlocked: true`, next threshold 35 and cap 50.
- Expect six patches. Append the next IDs to `pack/varp.pack` and `pack/loc.pack`, create the two named configs, place one shape 10 marker in the map and create the script. Verify the registered `agility_ticketpillar` model, `lastcombat`, commands, `mesbox`, `mesbox_page` and `message4`. Reject [travel arrival tiles](gameplay.md), conflicting symbols, variables, helpers and global `aploc1–3` or `oploc1–3`. Copy only the model to the dedicated marker. Show all changes, links and warnings. Submit only `review.reviewId` to `createGameplay` after review. Files are create-only.
- `oploc1` and `oploc2` call `_begin`. Queue `_complete` with `weakqueue*` at `ticks - 1`. A new click clears the previous interaction. Recheck elapsed ticks, player coordinates, combat state, adjacency, plane and the exact marker type at the original tile. Require the unlock before starting and again on completion. Action 2 also reports world X, Z and plane, even at the cap.
- `_award` limits the gain to remaining XP before addition. `_level` returns the level and next threshold, or 0 as the second value at maximum. Compare old and new levels once, so crossing several thresholds still announces the unlock. `oploc3` calls `_progress` for a four-line message. The standard example takes two completed surveys to unlock Triangulate. One triangulation reaches level 5.
- `%skill_surveying_xp` is a permanent, server-side integer. A new player starts at zero. The Engine saves nonzero permanent variables by numeric ID. Preserve the assignment across builds sharing saves. `PlayerStat.ts` fixes the 21 native stat indices. Never reuse a disabled index. This skill leaves native stats and the Skills tab unchanged.
