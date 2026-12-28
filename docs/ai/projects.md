# Create a Content project

`packages/core/{new-project,landscape,landscape-check}.ts` · [Desktop IPC](desktop-api.md) · [Walkthrough](../humans/projects.md)

`pickTemplate()` and `pickParent()` open native directory pickers and return `null` on cancel. Main retains the selected paths. Template inspection runs in the worker. `Template` reports canonical `root`, `revision`, `maps` count, source `bytes`, `canCompile` and `canPlay` for local integrations. The latter two flags describe the environment before testing the new map.

`createProject({name, landscape?})` returns the active `Project`. After choosing both folders, this creates a nine-square sandbox that produces 36 streams with **Pack all maps**.

```ts
await window.studio.createProject({
  name: 'South coast',
  landscape: { x: 50, z: 50, size: 3, startX: 3232, startZ: 3232, terrain: 'ocean' },
})
```

- Gate with `ready()`, then confirm any HUD or gameplay drafts. `projectName` allows 1–80 characters starting with a letter, number, `_` or `-`. Reject reserved names, paths, occupied destinations, overlap and links.
- `inventory` uses `packer/full.ts` roots plus `wordenc` and notices. Copy the supported source and asset formats, including the [HUD layout](hud.md). Other JSON files are excluded. Require `maps`, `scripts`, `pack`, `models` and `textures`. Ignore hidden metadata, local settings, build output and credentials.
- Stage in an exclusive temporary sibling, load a [Workspace](workspace.md) and validate all maps with `MapBuild`. `cancelProject()` aborts at worker yield points. Only publish after validation and another destination check. Failure removes staging and preserves the active workspace. Success updates the workspace root, watcher and `last-project.txt`. See [revision detection](revisions.md).
- Omit `landscape` to copy maps. Empty requires 289. `coveragePlan` accepts `size: 1 | 3`, `terrain: 'grass' | 'ocean'` and whole center square X/Z. All squares must fit client X 0–99 and Z 0–254. Plane-0 start uses world coordinates. Require the full 7 × 7 clearing within the layout.
- Use the new-square helpers `squareFloors`, `squareTile` and `squareSource` to generate only the requested [JM2](content-formats.md) files, with grass in the clearing. Replace `pack/map.pack` with sequential m/l pairs from 0. Other pack assignments stay intact. `maps/labels.txt` contains `=Landscape/start,x,z,1`, the marker for `Project.start` and `playIssues`.
- Rebuild the three area tables needed by the 289 world map compiler. Write one plane-0 row per 8 × 8 zone of each generated square to `maps/free2play.csv`. Start `maps/multiway.csv` and `maps/ignore.csv` empty.
- `playerStart` reads literal `super(level,x,z,...)` arguments from the bundled 289 player constructor. `landscapeIssues` checks that start, direct `p_teleport` literals and `map_findsquare` origins in login and player_death handlers for ground and flag 1. Scan `.rs2` and `.constant` for missing literal squares outside comments and strings. Unverified origins, handlers, dynamic or unsupported direct destinations and missing references disable Play. This is a conservative static check with no script execution. Repeat on the private play build after applying draft changes.
