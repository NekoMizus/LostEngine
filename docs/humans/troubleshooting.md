# Fix a problem

## The editor won't open

Check that you ran `npm ci` in the folder containing LostEngine's `package.json`. Run `node --version` and check for 24 or later. Run `npm start` in the same folder. A graphical desktop with WebGL 2 is required for the 3D view. See [setup](installation.md).

## I see the wrong world or no map

Choose **File → Open Content folder** and select the folder that contains `maps`, `pack`, `models`, `textures` and `scripts`. Check the folder name at the top and the [revision](compatibility.md) beside **World**. If a specific folder keeps opening at startup, check whether `LOSTENGINE_CONTENT` is set.

## I can't find or select something

- Choose **Select**, then **View → Reset camera**. Use the eyes beside **Terrain** and **Scenery** under **Layers** to show both. Check the active plane.
- Use **World → Objects** for existing scenery on the active plane. Use **Assets** to find designs you can place.
- Alt-click the ground, then look in **Tile contents**. Several objects can share one tile.
- Choose **View → Diagnostics** for missing files. The example 289 checkout lists 14 model IDs with no matching `.ob2` file. Other projects may show a different count.

## Leaves, walls or roofs suddenly disappear

Check the **Tree** and **Crate** thumbnails in **Assets → Scenery**. If they also lose their surfaces, the graphics system may have reset. LostEngine keeps the texture pixels in memory and redraws the map and previews when graphics recover. Your selection and unsaved edits stay in place.

If the view stays blank, [review and save](saving.md) any edits you want to keep before restarting the editor. If only roofs are missing, check **World → Layers → Upper levels**.

## A preview turns red or a brush stops

Check the complete brush or group. Every tile or scenery anchor needs an existing square and a valid plane (0–3). A missing destination rejects the whole edit. Move inward or reduce the brush size. A red **Block** preview is normal on valid terrain. If squares are loading, wait for the edit or press **Esc** to cancel. Spawn placement stays inside the active square.

[Sculpt terrain](islands.md#reshape-the-ground) works on plane 0. It may need a neighboring square to read shared corners, check water edges or smooth a slope. Gray corners touch water and stay fixed during height edits. When adding water, leave a walkable bank beside each fishing spot, including spots across a boundary.

## I can't open a source file, build or save

You can switch areas with unsaved edits. If another action opens a review, finish [saving or discarding](saving.md) and repeat the action. For an outside change to a map, try [Shared edits](projects.md#merge-a-shared-square) first. For a duplicate name or unavailable ID, preserve your work separately, reload the project and pick an unused symbol. If a backup fails, check free space and write access to the editor's user data folder before retrying.

## Compile or Play is dimmed

Choose **Build → Runtime status**. Check that the Content, compiler and client revisions match, then follow the [289 or 291 setup](building-and-playing.md#when-compile-or-play-is-unavailable). The `LOSTENGINE_STANDALONE=1` setting disables integration at build time. Remove that setting and restart with `npm start`. Hover over **Play** for its requirements. For an [empty landscape](projects.md#start-an-empty-landscape), check the unresolved destinations under **Map only · Check Play**.

## My change doesn't appear in the game

For unsaved edits, start a new [Play draft](playtesting.md#try-an-unsaved-edit). For a saved dialogue change, try [Reload scripts](playtesting.md#reload-a-saved-script). Otherwise save the file and click **Play** to load a fresh build. **Pack map** only exports map data. If a script fails to compile, check the reported file and the last change you made.

## A historical checksum doesn't match

This command-line comparison checks whether terrain and scenery match an original release. An intentional edit can change that result. Keep your changes. Use [the pack command without a historical file](../ai/commands.md) to check an edited world, or compare a separate unmodified copy to the matching release.
