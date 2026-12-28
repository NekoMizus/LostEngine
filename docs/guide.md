# Editor and build guide

[Documentation home](index.md) · [For humans](humans/index.md) · [For AI](ai/index.md)

## Choose a project

[Set up the editor](humans/installation.md) and [check the revision](humans/compatibility.md). Choose **File → New project** to [copy a template or start an empty landscape](humans/projects.md). Use **File → Open Content folder** for existing sources and **File → Browse cache** for [read-only archives](humans/cache-browser.md). For JS5, select the reading profile and [scan coverage](humans/cache-browser.md#measure-js5-coverage) to find unsupported records. Use **File → Export cache copy** for a [verified offline replacement](humans/cache-browser.md#export-a-legacy-cache-copy) of one 289 gzip group.

Choose **File → Asset viewer** to [browse Content, disk caches or OpenRS2 ZIPs](humans/asset-import.md). Use **File → Import assets** to compare revisions and save approved changes with a restorable backup. For incompatible JS5 artwork, [preview a conversion to the project's style or choose a replacement animation](humans/asset-import.md#convert-incompatible-hd-artwork). See the [asset library API](ai/asset-import.md) for dictionary formats and selection rules.

Use **File → Transfer map square** to [match symbols and replace one square in another project](humans/projects.md#transfer-a-map-square). Check that four streams packed, then review the square before saving.

Use **File** to [restore a saved batch](humans/saving.md#restore-a-saved-batch), [inspect Git changes](humans/projects.md#compare-saved-changes-in-git), [merge a shared square](humans/projects.md#merge-a-shared-square) or [install an NPC or item inspector](humans/projects.md#install-an-inspector). Choose **Keep map draft** when closing to [resume after restart](humans/saving.md#resume-a-map-draft).

## Edit Content

[Make a first edit](humans/getting-started.md), [find a tile](humans/navigation.md) or [edit a definition](humans/definitions.md). Paint floors, collision and scenery across existing map squares in one stroke. Move or paste a group across a boundary and undo the whole change in one step. **Save file** or **Save all changes** writes directly to the open project. [Review changes and recover from conflicts](humans/saving.md) before switching projects.

Choose **UI → HUD Designer** to [arrange minimap orbs, bind live meters and configure player actions](humans/hud.md). Edit and simulate layouts on every Content profile. Play them on 289 or 291.

Use **Gameplay** in revision 289 to [connect travel destinations](humans/gameplay.md#connect-two-destinations), [draw a patrol](humans/gameplay.md#draw-an-npc-patrol), [direct a cutscene](humans/gameplay.md#direct-a-cutscene), [create a timed checkpoint course](humans/gameplay.md#create-a-timed-checkpoint-run), [design a two-phase boss](humans/gameplay.md#design-a-two-phase-boss) or [create a custom skill](humans/gameplay.md#create-a-custom-skill).

Open [Art](humans/art.md) in revision 289 to import and reshape models, [assign animation labels](humans/art.md#assign-animation-labels), animate an NPC, paint textures and sprites, frame item icons, lay out interfaces or manage local sound and MIDI files. Review the binary and its related registrations together before choosing **Save asset**.

[Make a revision 289 item](humans/definitions.md#design-an-item), compare bonuses with the original and test a two-handed weapon in Play.

[Configure monster combat](humans/definitions.md#configure-monster-combat), inspect AI handlers and preview an attack before saving.

[Edit shop stock](humans/definitions.md#edit-shop-stock), preview prices and test restocking with Zeke.

[Edit a gem recipe](humans/definitions.md#edit-a-gem-recipe) and check Crafting requirements, success chances and XP in revision 289.

[Balance Woodcutting progression](humans/definitions.md#balance-woodcutting-progression) and compare successful chops and training time in revision 289.

[Design spell effects](humans/scripts-and-spells.md#design-spell-effects) and preview a replacement projectile for Wind Strike in revision 289.

[Build an item delivery quest](humans/scripts-and-spells.md#build-an-item-delivery-quest) with persistent progress, an optional journal and one reward in revision 289.

[Write branching NPC dialogue](humans/scripts-and-spells.md#write-branching-npc-dialogue) and preview both endings before compiling a revision 289 script.

[Edit weighted drops](humans/scripts-and-spells.md#edit-weighted-drops) and check exact odds before saving a revision 289 script.

[Design a revision 289 NPC](humans/definitions.md#design-an-npc), preview a new outfit and check which actions have scripts before placing a spawn.

[Create a RuneScript file](humans/scripts-and-spells.md#create-a-runescript-file) from a blank draft or a named procedure. Review it alone or with pending map edits.

[Create a map square](humans/navigation.md#create-a-map-square) with flat grass or blocked ocean. Review the new file, any archive IDs and an optional label before writing.

[Generate Codexia](humans/islands.md), [sculpt beaches and hills across map squares](humans/islands.md#reshape-the-ground), [build a cottage](humans/islands.md#start-a-cottage), [generate a biome](humans/terrain-and-brushes.md#generate-a-biome), [generate a dungeon](humans/map-editing.md#generate-a-dungeon), or take the island ferry from Port Sarim.

### Edit groups and paint with brushes

[Choose a layer, right-click a target or paint collision](humans/layers.md). [Preview a walking route](humans/layers.md#preview-a-walking-route) before saving. [Inspect a blocked step](humans/layers.md#inspect-a-blocked-step) to find the wall or terrain flag responsible.

[Select and copy groups](humans/map-editing.md), [rotate a room with its floor](humans/map-editing.md#copy-or-move-a-rectangular-area), [save and reuse prefabs](humans/map-editing.md#save-and-reuse-a-prefab), [sample and paint tiles](humans/terrain-and-brushes.md) or [place scenery and spawns](humans/objects-and-spawns.md). [Edit one spawn](humans/objects-and-spawns.md#edit-one-spawn) to move a character or change a ground item quantity.

## Build and play

[Pack a map or run a local playtest with or without sound](humans/building-and-playing.md). For 289 or 291, check **Build → Runtime status** for the [matching compiler and player](humans/building-and-playing.md#when-compile-or-play-is-unavailable). [Inspect pack outputs](ai/packing.md) for file names and verification rules.

[Export a local game](humans/building-and-playing.md#export-a-local-game) to run a saved 289 world without the editor on Linux x64. Supply the trusted client and matching key separately.

[Prepare a server release](humans/releases.md) to compare saved 289 builds, test a release in isolation and switch back with the service stopped.

[Play a draft, run several clients, inspect NPCs, change a quest stage or debug RuneScript](humans/playtesting.md) from the editor. [Compare melee fights](humans/playtesting.md#compare-melee-fights) from an NPC definition, even without a local Engine.

## Command line

See [Commands and environment](ai/commands.md) for setup, launch and both packers. To check an edited project without exporting, replace `.ai/LostCity/Content` with the path to your Content folder. Keep the final dash.

```sh
npm run pack -- .ai/LostCity/Content -
```

## Development

Use the [package map](ai/architecture.md) and [test guide](ai/testing.md). For an editor feature, update the relevant human walkthrough and AI contract together. Keep links in the section indexes usable from the repository.

### Build this manual

Run from the repository root with Python 3.12. These commands use a temporary environment in Bash. Keep it until you finish previewing.

```sh
mkdir -p .ai/tmp
export TMPDIR="$(mktemp -d "$PWD/.ai/tmp/docs.XXXXXXXX")"
python3.12 -m venv "$TMPDIR/venv"
"$TMPDIR/venv/bin/python" -m pip install -r docs/requirements.txt
"$TMPDIR/venv/bin/python" -m pip check
"$TMPDIR/venv/bin/python" -m sphinx -E -a -n -W -b html docs "$TMPDIR/html"
```

Open `index.html` in the temporary `html` folder. Check both sections and try searching for `MapBuild`. Remove the temporary task folder when finished. Read the Docs uses the root `.readthedocs.yaml` and the same pinned dependencies. Building the manual requires no LostCity files.

### Credits

The screenshots show LostEngine running LostCityRS Content revision 289. Game assets shown in the editor belong to Jagex Ltd. See `THIRD_PARTY_NOTICES.txt` in the repository for the Lost City, bzip2 and cache dictionary notices.
