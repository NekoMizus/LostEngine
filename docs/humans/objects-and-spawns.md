# Place scenery, characters and items

**Scenery** stays in place. A **spawn** tells the game where a character or ground item starts. The editor uses markers to show these starting points.

## Add a barrel

1. Open **Assets** at the bottom and choose **Scenery**. Search for `Barrel`.
2. Click the barrel. Check that **Place** and **1×1** are selected.
3. Point at an empty tile. Press **R** to turn the preview and click once to place the barrel.
4. Press **Esc**. Select the barrel and check **Tile contents**. Press **Ctrl+Z** to undo, or [save your work](saving.md).

To add another instance of an existing object, use **Sample** and click the original. To copy a set of objects, use [group selection](map-editing.md).

## Set a starting point

1. Choose **NPCs** in **Assets** for a character or **Items** for a ground item. In revision 289, try searching for `Hans` in NPCs.
2. Click the asset, then click the intended tile once. Each click adds a spawn. Items start with a quantity of one.
3. Press **Esc**, then Alt-click the tile. Look under **Tile contents** to confirm the name and count. The **NPC spawns** or **Ground items** layer turns on automatically.

You can hide markers in **World → Layers** without deleting spawns. To see a character move in the world, use a [local playtest](building-and-playing.md).

## Remove a placement or spawn

For scenery, select it and press **Delete**. For a spawn, Alt-click the tile and find the entry with a trash icon in **Tile contents**. **Clicking that spawn row removes it immediately from the draft.** Undo with **Ctrl+Z** if you clicked the wrong one.
