# LostEngine

LostEngine is a desktop editor for LostCity Content. Explore a 3D map, change scenery and spawns, paint floors, inspect models and animations, and edit definitions and scripts. LostEngine packs maps independently and can [compile and playtest revisions 289 and 291](docs/humans/building-and-playing.md#when-compile-or-play-is-unavailable) with matching local runtimes.

## Run the editor

Use Node.js 24 or newer, npm and a desktop with WebGL 2. Run these commands from the repository root.

```sh
npm ci
npm start
```

On first launch the editor looks for `.ai/LostCity/Content`. Choose **File → New project** to [copy local Content or start an empty landscape](docs/humans/projects.md). Use **File → Open Content folder** for an existing checkout. **Save file writes directly to the selected folder.** [Save history and draft recovery](docs/humans/saving.md) are local to this editor.

Choose **File → Asset viewer** to [explore Content, disk caches and OpenRS2 ZIPs](docs/humans/asset-import.md). With a project open, **Import assets** compares revisions and saves selected changes with a backup.

## Make a first edit

1. On revision 289, start in Lumbridge with the tree at `3225, 3232` selected. Left-drag to pan, right-drag to orbit and scroll to zoom.
2. Press **R** to rotate the tree or **M** and click its destination. **Ctrl+Z** undoes an edit.
3. Press **Ctrl+S** to inspect the diff for `maps/m50_50.jm2`. Choose **Save file** to apply it.
4. Choose **Pack map → Show files** to inspect the four map streams and their manifest.

Right-click the map for actions on the selected plane. In **World → Layers**, click a name to [choose a tool or paint collision](docs/humans/layers.md) and use the eye to toggle visibility.

[Build Codexia](docs/humans/islands.md) to try island generation, terrain sculpting, fishing pools and the Port Sarim ferry.

[Try an unsaved draft](docs/humans/playtesting.md) in a muted local world or compare combat outcomes from an NPC definition.

Use [Gameplay](docs/humans/gameplay.md) in revision 289 to build travel routes, NPC patrols, cutscenes and timed checkpoint runs.

Use **UI → [HUD Designer](docs/humans/hud.md)** to arrange minimap orbs, show live values and assign player actions.

Open [Art](docs/humans/art.md) in revision 289 to edit models, animations, textures, sprites, inventory icons and interfaces, or import sounds and MIDI.

## Documentation

- [For humans](docs/humans/index.md) — Follow the illustrated first edit, explore the controls and troubleshoot a project.
- [For AI](docs/ai/index.md) — Find API signatures, Content formats, commands and tests by task.

The [documentation home](docs/index.md) links both sections and the [editor and build guide](docs/guide.md). [Third-party notices](THIRD_PARTY_NOTICES.txt) cover the local LostCity integrations.
