# Tests

Run at root. See `AGENTS.md`. Keep original `.ai/LostCity/` read-only.

```sh
mkdir -p .ai/tmp
export TMPDIR="$(mktemp -d "$PWD/.ai/tmp/test.XXXXXXXX")"
npm run check
npm test
npm run test:desktop -- --output="$TMPDIR/results"
```

Use `launchStudio` from `tests/desktop.ts` for every desktop test. It passes `--class=Codex` on launch and restart so test windows follow the same [i3 assignment as manual runs](commands.md). The X11 class check in `tests/desktop.spec.ts` requires `xprop` and skips on native Wayland.

| File | Coverage |
| --- | --- |
| `tests/hud.test.ts`, `tests/hud-channel.test.mjs`, `tests/hud.spec.ts`, `tests/hud-world.mjs` | Layout, source profiles, binding checks, rollback, socket scope, menus, scaling, 289 and optional 291 Play, combat and player settings. Export and release tests also exercise the HUD. |
| `tests/releases.spec.ts`, `tests/game.test.ts` | Dry run, two immutable releases, managed launch and lock, readiness failures, corruption, stale selection, rollback and save isolation |
| `tests/game.test.ts`, `tests/game.spec.ts` | Local export inventory and cleanup, launch without editor dependencies, two muted logins, saved coordinates, shutdown and corruption |
| `tests/transfer.test.ts`, `tests/transfer.spec.ts` | Shuffled map IDs, zero sentinels, conflicts, stale reviews, save history and reloaded tree identity. Set `LOSTENGINE_TEST_CONTENT_291` for a real 289 → 291 desktop transfer. Otherwise the destination uses another 289 copy. |
| `tests/runtime.test.ts`, `tests/runtime.spec.ts` | Missing or mismatched adapters, fractional revisions, stage isolation, standalone UI. Set `LOSTENGINE_TEST_CONTENT_291` and `LOSTENGINE_ENGINE_291` alongside 289 to exercise the switch, all 2,168 streams, muted login and live Cook. Without the 291 test input, the switch test skips. |
| `tests/projects.spec.ts` | Native picker results, dialog focus, immediate close after undo, template isolation, optional 289 landscape compile, dependent map restores, saved island restoration, conflict recovery, Git navigation, shared edits and persistent NPC/item inspectors |
| `tests/new-project.test.ts` | Guarded copies, fractional profile hints, both empty layouts, area tables, pack IDs, login and respawn checks |
| `tests/backups.test.ts`, `tests/recovery.test.ts` | Byte restoration, removed and reused ID checks, older databases, failed transactions, history limits and isolation, checkpoint budgets, cursor persistence, shutdown flush and disk conflicts |
| `tests/git.test.ts`, `tests/shared.test.ts` | Disposable Git repositories, unusual paths, staged and unstaged diffs, coalesced events, three-way tile and stack merges |
| `tests/extensions.test.ts` | Manifest rejection, private copies, toggles and damaged installations |
| `tests/maps.test.ts` | JM2 roundtrip, streams, spawns, field editing, stale/linked writes, profiles, optional checkout comparison |
| `tests/spawns.test.ts` | Row identity, stale targets, item bytes, capacity, fishing banks and undo |
| `tests/art.test.ts` | OBJ, OB2, animation masks and delays, layouts, icon projection, PNG frames, synth and MIDI bounds, links, stale reviews and binary rollback |
| `tests/item.test.ts` | Item row preservation, changes by occurrence, weights, offsets, slot conflicts, references and typed parameters |
| `tests/playtest.test.mjs`, `tests/session.test.mjs` | World commands, quest dependencies, generation handles, reload rollback, failed launches, stale replies and client cleanup |
| `tests/melee.test.ts` | Inclusive rolls, equipment slots, defaults, caps and repeatable combat trials |
| `tests/playtest.spec.ts`, `tests/playtest-world.mjs` | Drafts and cancellation, muted clients, trade, console, live entities, Cook dialogue and journal, script reload, paused loops, combat rolls and trial worker |
| `tests/combat.test.ts` | Combat row grouping, source preservation, defaults, typed references, constants, numeric bounds and AI precedence |
| `tests/shop.test.ts` | Sparse slots, stock limits, row preservation, timing, owners, direct calls and prices |
| `tests/recipe.test.ts` | Gem table identity, schema variants, source preservation, input uniqueness, rate pairs, messages and rewards |
| `tests/progression.test.ts` | Woodcutting schema, level thresholds, training rates, locked trees, exact rounding and literal source edits |
| `tests/spell.test.ts` | Combat schema, exact tuple edits, missing references, conversion rows, timing and arc endpoints |
| `tests/skill.test.ts` | Skill thresholds and limits, handler conflicts, dialogue and model dependencies, stale reviews, rollback and manual edits |
| `tests/boss.test.ts` | Strict HP boundary, healing, handler ownership, asset resolution, stale reviews and dedicated allocations |
| `tests/gameplay.test.ts` | Two-way routes, endpoint checks, shared spawn identity, patrol turns and waits, camera bounds and delays, ownership, stale reviews and rollback |
| `tests/quest.test.ts` | Delivery checks, one-time reward, escaping, handler ownership, journal registration, stale review and guarded rollback |
| `tests/dialogue.test.ts` | Dialogue round trips, escaping, link validation, cycles, locked quest and shop logic, handler isolation |
| `tests/drops.test.ts` | All 128 outcomes, fixed totals, fallback, independent and guaranteed rewards, source spans, unsafe control flow and input validation |
| `tests/npc.test.ts` | NPC section copying, repeated fields, comments, numeric limits, action resolution and draft geometry isolation |
| `tests/scripts.test.ts` | Dialogue indexing, RuneScript templates, empty sources, path validation, indexing, exclusive creation and guarded rollback |
| `tests/square.test.ts` | Creation and packing across source profiles, ocean eligibility, stale reviews, collisions and guarded rollback |
| `tests/island.test.ts` | Island geometry, accessible pools, sculpting, linked saves and conflicts |
| `tests/route.test.ts` | Walking distance, corner checks, gates, diagonals, bridges, unknowns, limits and seam loading |
| `tests/collision.test.ts` | Eight directions, walls, projectile masks, bridges, footprints, seams, unknowns, stacked edits and stale previews |
| `tests/layers.test.ts` | Layer activation, collision bits and packing, menu targets and isolated placement edits |
| `tests/stream.test.ts` | Camera coverage, cache retention, late reads, multi-square history, review gates and discard |
| `tests/biome.test.ts` | Seeded floor patches, rotated footprints, spacing, protected tiles, adjacent banks, validation and history |
| `tests/dungeon.test.ts` | Seeded geometry, wall edges, connectivity, conflicts, JM2 determinism and history |
| `tests/room.test.ts` | Wall and roof orientations, symbols, conflicts, cancellation, packing, undo and redo |
| `tests/area.test.ts` | Area rotation, layers, stacked spawns, overlapping moves, validation, history, JM2 section endings |
| `tests/prefabs.test.ts` | Symbol resolution, rotations, selected layers, SQLite persistence, names, isolation and corrupt records |
| `tests/tools.test.ts` | Groups, pivot rotation, invalid paste, stroke interpolation and deduplication |
| `tests/sculpt.test.ts` | Seam heights, falloff, backtracking, smoothing, protected pools, missing and delayed neighbors |
| `tests/borders.test.ts` | Four-square strokes, fishing banks across square boundaries, packed terrain and stacked scenery, deferred loading, cancellation and atomic failures |
| `tests/legacy.test.ts`, `tests/legacy.spec.ts` | Offline cache copy, gzip version and size limits, broken chains, cancellation, input isolation, stale review, staged corruption and reopening. |
| `tests/import.test.ts`, `tests/import-sources.test.ts`, `tests/hd-art.test.ts`, `tests/library.spec.ts` | Asset conversion, dictionary, dependency choices, HD geometry, style references, private model copies, motion approval, stale reviews, rollback, viewer and restore. Optional local OpenRS2 ZIP and keys in `.ai/revs/468` and a ZIP in `.ai/revs/681`. |
| `tests/cache.test.ts`, `tests/cache.spec.ts` | Generated JS5 indexes and records, mixed groups, bounded diagnostics, checksum, profile, protocol and length errors, cancellation, Electron coverage and partial fields. See [sample results](cache.md#sample-runs). |
| `tests/skill.spec.ts` | Preview Surveying, place the marker and review all six files. `tests/skill-world.mjs` checks 289 operation handlers, two players, interrupts, progress text, save packets, XP cap and all native stats without audio. |
| `tests/boss.spec.ts` | Draft, HP and animation preview, review, create and compile a boss. `tests/boss-world.mjs` drives two static spawns without audio and checks damage queues, attack intervals, healing, target loss, poison, kill credit and respawn. |
| `tests/studio.spec.ts` | Gameplay design, conflict recovery, preview, compile and private 289 world checks via `tests/gameplay-world.mjs` for both routes alongside Codexia, patrol circuits and interruption, repeated camera sequences, checkpoint timing, abandonment, timeout and player save reload. Quest design, conflict recovery, compilation, refusal, acceptance, logout, resume, inventory checks, journal and repeat visits in a muted world. Dialogue preview, conflict, reopen, compile and both endings in muted clients, spell preview, projectile swap, conflict recovery, compile and Wind Strike cast in a private 289 world, Woodcutting worksheet, source conflict, compile, level thresholds and XP for a successful chop in a private 289 world, gem recipe review, conflict, compile and chisel level checks in a private 289 world, shop edit, conflict, compile, trade and timed refill in a private 289 world, drop table review, save, reopen and compilation, combat preview, handler inspection, missing handlers, repeated overrides, stale save, reload and warrior retaliation with the new animation in a private 289 world, item duplication, preview, placement, compile and wielding with a shield in Play, NPC copy, preview comparison, missing references, script matches, placement and 289 compile, new script, mixed review, competing file, compile and symbol search, individual spawn selection, move, removal, quantities, restart and packing, route preview, obstacle inspection, opening a gate and undo, edge inspection, wall replacement, removal, rotation, terrain clear, undo and packed restart, biome clearings, palette edits, restart and packing, dungeon preview, conflicts, reseeding, save and packing, Room preview, opening changes, cancellation, restart and packing, Sculpt preview, four-square undo and packed heights after restart, prefab restart, rotation, deletion, save and missing symbols, Area drag, repeated paste, rotation, overlapping move and boundary rejection, new square preview, cancellation, retry and focus, four-square brush and rotated moves, missing neighbors, multi-square review, stale file retry, Codexia generation and linked save, Electron graphics recovery, zoom and cross-square travel, layer tools, right-click menu, collision save and pack, undo/redo, save, export, animation, spell, duplicate, optional compile/play/cache |

- Filter `tests/studio.spec.ts` with `--grep "Art tools"` to exercise the file pickers, model and NPC copies, motion, palette previews, graphics recovery, icon and interface edits, MIDI registration and synth playback. Use the synthetic pulse and silent MIDI in `tests/art-fixtures.ts`. With Play available, the muted client verifies the NPC sound buffer, sword pixels and shop visit.
- Run a subset with `npm test -- tests/tools.test.ts`. Checkout tests read fixed `.ai/LostCity/Content` and `.ai/LostCity/Engine/data/raw/maps.crc` when available and detected 289. Original 534 squares → 2,136 streams, 1,068 historical CRCs. Edited fixtures can fail CRC test. [Validate edits](commands.md) without CRC.
- Desktop suite builds then runs Playwright. Needs display and 289 Content. `LOSTENGINE_CONTENT` overrides input. Missing input skips. Disposable Content copy + isolated Electron profile. With Engine, expect 2,136 verified streams, local login and cache inspection. Without Engine, assert Play/Compile disabled.
- Stop launched processes and remove only this task's temporary directory after review, including on failure. [Documentation checks](../guide.md).
