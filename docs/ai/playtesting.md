# Local playtesting

Revisions 289 and 291 · [Desktop IPC](desktop-api.md) · [Examples](../humans/playtesting.md). Types and command validation in `packages/core/playtest.ts`. Session state and late reply checks in `packages/core/play-session.ts`. Editor UI in `packages/editors/playtest.tsx`.

## Session

`Desktop.play(muted?, {draft?, controls?, debug?})` replaces the current session. Subscribe with `onPlay` before launch. `PlayStatus` includes a monotonically increasing ID, client numbers, modes, script revision, breakpoints and optional pause. Undefined status ends the session. Use `playControl(status.id, request)` for all actions.

- `apps/desktop/playtest.ts` owns one child, a loopback URL, up to four sandboxed, in-memory partitions and pending calls. Each window inherits the session mute setting. `add` opens a numbered client, `stop` destroys all clients. Last window close, child exit, project or revision change and editor exit dispose the session. Reindexing the same root after a save preserves it.
- `apps/desktop/play.mjs` sends the startup URL first. Subsequent child IPC uses request ID and command, then the same ID with a reply or error. `apps/desktop/controls.mjs` drains at most 16 queued calls at the start of `processWorld`. A 20-second request timeout stops the world to avoid replaying an uncertain mutation. Live tools can be unavailable while ordinary clients still work.
- `sample` reads existing zones within 24 tiles on the requested plane, at most 96 entities. `players` lists up to 16 connections. Handles combine kind, slot and generation. NPC removal or a new client invalidates the handle. Track explicitly by handle. Check `lost` for despawn or reuse. Only NPCs include a starting tile (`spawn` from the runtime's start X, Z and level). Rings use a separate viewport group. Sampling waits 800 ms after a reply and stops while hidden.
- `controls: true` enables `teleport`, `give`, `heal`, `quest` and `stage`. Both main and child validate. Recheck the selected connection at execution. Teleport checks loaded collision. Give uses item symbol and count 1–1,000,000 and tries the add on a copied inventory. Heal uses the runtime stat opcode. No network command listener.
- Cook stages require an integer permanent `cookquest` and `^cook_complete = 2` in `scripts/general/configs/quest.constant`. `stage` checks `expected`, captures the initial value per connection and accepts 0, 1, 2 or `'restore'`. Only `setVar` runs. Reopen `questlist:cook` for the journal. Never invoke the completion queue to update the stage.

## Draft and reload

For [HUD drafts](hud.md#review-and-save), pass `{hudReviewId}` as the draft. The worker revalidates the reviewed design against both projects and writes only into the copy.

For map and source drafts, `store.playDraft` clones the review or ordered related patches, JM2 drafts and source patch. `PlayDraft.files` lists expected files in order, including repeats. `apps/desktop/play-build.ts` checks this list and calls `Workspace.checkPatches` on the live root for original text, script creation, allocations and map validation. Only `saveBatch(copy, checked.patches)` writes. [fullBuild](packing.md#fullbuild) compiles a fresh private stage. Drafts never replace the latest export or incremental base. Remove their stages after client exit or cancellation.

`reload` applies only to a saved non-debug world. Compare precompile input hashes, require existing `scripts/**/*.rs2` paths with unchanged declarations, compile separately, check generated IDs and recheck saved input hashes. The renderer cannot supply the candidate path. `apps/desktop/reload.mjs` checks the compiled tables, version, sizes, script IDs, names, lookup keys, argument types and opcode handlers. At a tick boundary, parse synchronously and restore all old lookups on failure. Suspended frames retain their ScriptFile references. Promote the input snapshot and increment `scripts` only after success. Discard candidate files in either case.

## Breakpoints

`debug: true` uses only saved sources. `runtime.mjs` adds an instruction hook before the program counter advances and adjusts tick scheduling only in the selected adapter’s `runtime-debug/` directory. `break` toggles one of 32 exact file and line mappings after checking editor text, disk and the running copy. `apps/desktop/debugger.mjs` sends a bounded source excerpt, stack and typed locals.

The world runs on a worker thread. Main-thread child IPC validates the current pause token and wakes an atomic wait for `step` or `continue`. Step stops on a line change, call or loop back-edge of that execution. Pauses share 9 seconds per tick to avoid client timeout. Expiry clears breakpoints and resumes execution. Parent disconnect exits the child.

## Basic melee

`packages/formats/melee.ts` uses saved catalog entries, resolved constants, last overrides and declared integer defaults. Compare the saved NPC with the current source draft. Reference files under `scripts/skill_combat/scripts/` include `combat.rs2`, `player/player_combat_stat.rs2`, `player/player_melee.rs2`, `player/pvm_hit_roll.rs2`, `player/pvm_combat_damage.rs2`, `npc/npc_combat.rs2` and `npc/npc_combat_melee.rs2`.

1. Read the weapon's combat style row. Stab, slash and crush select attack and opposing defense bonuses. Player attack, strength and defense each gain 8. Accurate adds another 3 attack, aggressive 3 strength, defensive 3 defense, controlled 1 to each. NPC levels gain 9. No prayers or boosts.
2. Roll bound = effective level × (bonus + 64). Sum equipment bonuses for the player. NPC attack uses `attackbonus`. Maximum hit = floor((strength roll + 320) / 640), then cap player damage at NPC `max_dealt`. Interval = `attackrate` ticks or 4 unarmed.
3. For inclusive integer attack and defense rolls with bounds A and D, ties miss. Probability = A / (2 × (D + 1)) when A ≤ D, otherwise 1 − (D + 2) / (2 × (A + 1)). Conditional damage is uniform from zero through max hit. Expected damage per swing = probability × max hit / 2.
4. `packages/editors/trials.worker.ts` runs `packages/formats/trials.ts` on numeric inputs. Mulberry32 starts each variant's fight i at seed + i. The player swings on tick 1, optional retaliation on tick 2. Player wins initiative on ties. Stop at 3,600 ticks and 5,000 trials per variant. Report wins, losses, timeouts and winning durations at 0.6 seconds per tick. Cancel or invalidate inputs by terminating the worker. Zero expected player damage is unwinnable.
