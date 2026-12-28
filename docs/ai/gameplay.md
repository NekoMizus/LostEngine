# Gameplay design · 289

`packages/core/{gameplay,gameplay-scripts,create-gameplay}.ts` · [Workflow](../humans/gameplay.md) · [Desktop](desktop-api.md)

```ts
type Gameplay = { name: string; points: Point[] } & (
  | { kind: 'travel'; members: boolean; coins: number }
  | { kind: 'patrol'; spawn?: { line: number; id: number; symbol: string }; waits: number[]; mode: 'loop' | 'reverse' }
  | { kind: 'cutscene'; shots: { height: number; aim: number; duration: number; delay: number; line: string }[] }
  | { kind: 'course'; checkpoints: number; limit: number; message: string }
  | { kind: 'skill'; symbol: string; thresholds: number[]; training: string; xp: number; ticks: number; unlock: number; advanced: string; advancedXp: number }
)
type Design = Gameplay | Boss
type GameplayReview = { reviewId: string; file: string; patches: Patch[]; warnings: string[]; links?: string[] }
newGameplay(kind: Gameplay['kind']): Gameplay
gameplayError(g: Gameplay): string
previewGameplay(options: Design): GameplayReview
createGameplay(reviewId: string): string
```

For a design without map points, see [boss encounters](boss.md).

Use world X/Z 0–16383 and plane 0–3. Start the name with a letter, up to 24 ASCII letters, digits, spaces or hyphens. For skills use `skill_` plus the separate `symbol`. For other tools prefix the name with kind and underscore, lowercase and collapse runs of spaces and hyphens to underscores. Scripts go under `scripts/general/scripts`, configs under `scripts/general/configs`. Both folders must exist.

## Point order and generated sources

- **Travel** uses [NPC A, arrival A, NPC B, arrival B]. Each pair adjacent on one plane. Exclude the Port Sarim island berth. New stationary `seaman_lorris` variant at both ends, `opnpc1` keyed by `npc_coord`. Gate both ways on world membership when enabled, `map_blocked` and optional `inv_total` before charging 0–2147483647 coins.
- Review and save scan `scripts/general/scripts/travel_*.rs2` for literal `$dest` coordinate assignments outside comments and strings. Protect those arrivals from new route points, patrol stops, course points, scene NPCs and skill markers. Camera and look-at points can overlap.
- **Patrol** uses 2–16 stops on one plane. Stop 1 identifies the selected NPC row by local position, 1-based line, ID and symbol. Require stationary size 1 with walk animation and no owned movement or direct action handlers. Replace only that row. `patrolLegs` uses [walking routes](state.md#walking-routes) with size 1, limit 64, stops ≤31 tiles apart. Compress to ≤128 turns. New `.varn` turn index (ID assigned at compilation), `defaultmode=none`, `ai_timer`, `npc_walk` and 0–600 tick waits. Yield to combat and use line of walk for recovery. No native patrol or teleport.
- **Cutscene** uses [new stationary Watch NPC, camera 1, look 1, …]. All within 14 tiles of trigger on the same plane. 1–8 sequential shots, duration 1–50 ticks after delay 0–50, ≤100 total. Camera height 1–4096, look height 0–4096. `opnpc1` calls named procedures with private chat, `cam_moveto`, `cam_lookat` and one `p_delay(0)` per tick. Reset on exit, displacement or recent combat. Normal timer provides fallback after protected access ends. `sceneFrame` drives an independent orthographic viewport at 600 ms/tick.
- **Course** uses [start, 1–15 ordered checkpoints, finish, return] on one plane. Place individually named `agility_ticketpillar` variants (shape 10) with consecutive IDs for the base symbol, `_check_N` and `_finish`. Leave return clear. Two `scope=temp` varps track next checkpoint (0 idle) and start tick. Each `oploc1` verifies `loc_coord` and passes its index to `_tag`, which checks elapsed `map_clock` against limit 1–6000 and clears before success. Normal timer handles timeout, `oploc2` abandons. Logout drops transient state. No matchmaking or rewards.
- **[Skill](skill.md)** uses one open tile for a dedicated marker, a permanent XP variable and a cancellable training queue. The second operation requires the configured level. The third opens Progress.

## Review and save

1. Gate on a clean map. Keep unfinished forms in `gameDrafts` by kind for the active root and revision. No map history changes. Preview using `window.studio.previewGameplay(g)`. Display `warnings` and all file diffs.
2. [Workspace](workspace.md) validates disk sources and ownership, map bounds, occupancy, collision and assets. Include neighboring squares with overlapping scenery. Group edits by filename and reparse with proposed pack IDs. NPC IDs must fit 11 bits. Check patrol, course and skill variables across variable kinds.
3. Pass only the latest review ID to `window.studio.createGameplay`. The worker consumes it, regenerates and compares the batch including read-only map, source and binary inputs, then publishes with guarded rollback and indexing. Never submit this review through ordinary `save`. Success returns the script path. Clear this draft and reload. On failure retain the form and request a fresh review.

Example using the [two-way route](../humans/gameplay.md#connect-two-destinations) points in order, set `kind: 'travel'`, `name: 'Swift'`, `members: true`, `coins: 12`. Expect one map patch, `pack/npc.pack`, `travel_swift.npc` and `travel_swift.rs2`.
