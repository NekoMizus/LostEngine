# LostEngine feature prompts

Pick one proposed feature and give its path to your coding agent. For example, try rectangular selection.

> Implement `.ai/plans/04-area-selection.md` in LostEngine. Follow `AGENTS.md`, check the current code against the prompt and verify the acceptance checks. Keep the work to this feature.

Numbers are stable references. The **Builds on** column points to earlier prompts whose work the feature uses. Check for equivalent code before starting a dependency. For a quick, independent task, try [spawn properties](12-spawn-inspector.md). For larger world editing changes, start with [multi-square drafts](01-multi-square-drafts.md).

The starting point is commit `4cbb0cc`. Treat example limits, controls and workflows as proposed defaults. Paths starting with `scripts/` or `pack/` refer to a Content project. Engine examples refer to the optional local 289 integration. Follow the [repository instructions](../../AGENTS.md) and consult the [AI reference](../../docs/ai/index.md) for current contracts.

## World editing

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [01 · Edit several map squares in one session](01-multi-square-drafts.md) | Keep changes while switching squares | — |
| [02 · Paint and move across square boundaries](02-cross-border-tools.md) | Make a single gesture span neighboring maps | 01 |
| [03 · Create a new map square](03-new-map-square.md) | Add land or ocean where no map exists | — |
| [04 · Select and copy rectangular areas](04-area-selection.md) | Copy a building together with its floor | — |
| [05 · Save and reuse prefabs](05-prefab-library.md) | Build a library of reusable structures | 04 |
| [06 · Sculpt larger landscapes](06-terrain-sculpting.md) | Shape continuous hills and riverbanks | 01 |
| [07 · Build rooms from a floor plan](07-room-builder.md) | Generate floors, walls, doors and roofs | — |
| [08 · Generate connected dungeons](08-dungeon-generator.md) | Create rooms and corridors from a seed | — |
| [09 · Generate natural terrain patches](09-biome-generation.md) | Paint a forest or meadow with a seed | — |
| [10 · Inspect and edit directional collision](10-directional-collision.md) | Explain which wall or tile blocks a step | — |
| [11 · Preview walking routes](11-route-preview.md) | Test reachability before launching Play | 10 |
| [12 · Edit individual spawn properties](12-spawn-inspector.md) | Move spawns and set item stack sizes | — |

## Gameplay and source editing

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [13 · Create RuneScript files](13-new-source-file.md) | Start a script without leaving the editor | — |
| [14 · Design NPCs visually](14-npc-editor.md) | Edit appearance, interactions and stats together | — |
| [15 · Design items and equipment](15-item-editor.md) | Create an equippable variant from an existing item | — |
| [16 · Configure monster combat](16-monster-combat.md) | Tune a monster’s attacks and defenses | — |
| [17 · Edit weighted loot drops](17-drop-tables.md) | See exact odds and change a supported drop table | — |
| [18 · Edit shop inventories](18-shop-editor.md) | Manage stock, restock intervals and shopkeeper links | — |
| [19 · Edit crafting recipes](19-recipe-editor.md) | Change requirements, outputs and rewards | — |
| [20 · Balance training progression](20-skill-progression.md) | Compare XP and effort across training methods | — |
| [21 · Design spell effects](21-spell-effects.md) | Preview casting, projectile and impact stages | — |
| [22 · Write branching NPC dialogue](22-dialogue-graph.md) | Create and play through a conversation tree | 13 for new files |
| [23 · Build a staged quest](23-quest-designer.md) | Author an objective, hand-in and one-time reward | 13 |
| [24 · Connect travel destinations](24-travel-routes.md) | Place two endpoints and generate a working route | — |
| [25 · Draw NPC patrol routes](25-npc-patrols.md) | Assign walking waypoints and pauses | — |
| [26 · Direct a short cutscene](26-cutscene-timeline.md) | Sequence camera moves, speech and delays | — |
| [27 · Create a timed checkpoint minigame](27-minigame-timer.md) | Build one playable course with scoring | — |

## Art, interfaces and audio

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [28 · Import a static 3D model](28-model-import.md) | Convert a simple OBJ mesh to a registered OB2 | — |
| [29 · Edit model geometry](29-mesh-editor.md) | Move vertices and recolor faces on a copy | 28 |
| [30 · Paint and replace textures](30-texture-painter.md) | Edit PNG pixels and preview the result in 3D | — |
| [31 · Edit animation keyframes](31-animation-timeline.md) | Create a new sequence using existing model labels | — |
| [32 · Edit sprite sheets](32-sprite-editor.md) | Change one interface graphic without shifting its neighbors | — |
| [33 · Compose item inventory icons](33-inventory-icon.md) | Adjust model framing and inspect a slot-size preview | — |
| [34 · Lay out game interfaces](34-interface-designer.md) | Move and resize existing interface components | — |
| [35 · Manage sound effects](35-sound-library.md) | Register an effect and link it to a game action | — |
| [36 · Manage songs and jingles](36-music-library.md) | Register user-supplied MIDI and find its triggers | — |

## Playtesting and debugging

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [37 · Play an unsaved draft](37-play-draft.md) | Test changes without writing to Content | — |
| [38 · Reload scripts during a playtest](38-script-reload.md) | Try a dialogue change without logging out | — |
| [39 · Debug RuneScript execution](39-runescript-debugger.md) | Break on source lines and step through a handler | — |
| [40 · Inspect live players and NPCs](40-live-inspector.md) | Compare a running entity with its spawn | — |
| [41 · Control a local test world](41-playtest-console.md) | Teleport, give test items and inspect results | — |
| [42 · Test quest stages](42-quest-state.md) | Jump a test player to a known quest state | — |
| [43 · Compare combat outcomes](43-combat-simulator.md) | Estimate damage and fight length for two setups | — |
| [44 · Run several local clients](44-multiplayer-tests.md) | Test a trade with two players in one world | — |

## Projects and teamwork

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [45 · Create a project from Content](45-new-project.md) | Make an independent workspace from a local template | — |
| [46 · Start a blank world](46-blank-world.md) | Keep the asset catalog and replace the starting landscape | 03, 45 |
| [47 · Back up and restore saved changes](47-save-backups.md) | Recover the entire batch behind a save | — |
| [48 · Resume unsaved work after restart](48-persistent-history.md) | Restore a draft and its undo history | — |
| [49 · Review Content changes in Git](49-git-changes.md) | See saved work alongside the repository baseline | — |
| [50 · Resolve concurrent edits](50-shared-edits.md) | Merge independent map changes from two editors | — |
| [51 · Install declarative editor extensions](51-extensions.md) | Add reusable inspectors without executing project code | — |

## Builds, revisions and caches

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [52 · Export a playable local build](52-game-package.md) | Launch a saved world without opening the editor | — |
| [53 · Prepare a server release](53-server-deployment.md) | Validate and switch between local server releases | — |
| [54 · Support a second full runtime](54-revision-runtime.md) | Compile and play revision 291 when a matching integration exists | — |
| [55 · Transfer maps between revisions](55-revision-transfer.md) | Remap placements by symbol and flag missing assets | — |
| [56 · Expand JS5 cache inspection](56-js5-coverage.md) | Decode more revision 500 records with clear diagnostics | — |
| [57 · Replace a group in a legacy cache copy](57-cache-copy.md) | Export a verified cache variant without touching the original | — |

## Advanced character and gameplay tools

| Prompt | Outcome | Builds on |
| --- | --- | --- |
| [58 · Assign model animation labels](58-model-rigging.md) | Make a custom mesh respond to an existing skeleton | 28 |
| [59 · Design a phased boss encounter](59-boss-phases.md) | Change attack behavior at a health threshold | — |
| [60 · Create a script-backed skill](60-custom-skill.md) | Add a persistent training activity with level unlocks | — |
