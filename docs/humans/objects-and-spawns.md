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

## Edit one spawn

Alt-click a tile and choose a row in **Tile contents**. Each row number identifies a separate entry in the current map file, even when two entries look identical. You can also right-click a visible marker in the active square and choose **Select and inspect**. Selecting a row shows its layer and leaves the map unchanged.

1. In revision 289, go to `3238, 3252` in **Map browser**. Select the second **Fishing spot** row.
2. Change **Z** to `3253`. The orange outline stays at the original tile. Look one tile north for the blue preview. A red preview and a message indicate an invalid destination.
3. Choose **Apply**. One fishing spot remains on the original tile and the other moves north. **Ctrl+Z** restores both entries in their original order.

Use world **X** and **Z** inside the active square and choose **Plane** 0–3. To replace the asset, search by name, symbol or ID and choose a match from the list. The list shows up to 100 alternatives of the same kind. For a ground item, enter a **Quantity** from 1 to 255. An existing zero can be left unchanged. For example, change the bronze arrow at `3205, 3227` to `255` and apply. **Tile contents** shows **Bronze arrow ×255**.

**Apply** adds all changes to that row as one undo step. [Review and save](saving.md) to write the file. **Cancel**, **Esc**, selecting another tile or switching tools drops the preview. **Inspect definition** opens the shared asset. Respawn timing and NPC behavior belong in definitions or scripts.

Each tile can hold 255 NPC entries and 255 item entries per plane. Placing or moving a fishing spot requires water and an adjacent bank to the north, south, east or west. The editor checks for a non-water tile without terrain movement blocking, including across a square boundary. Check scenery and actual access separately.

Painting terrain or blocking movement cannot take away the last walkable bank. LostEngine checks the whole stroke, including spots on the other side of a square boundary. If the stroke is rejected, open another bank on the same plane first or move the fishing spot.

## Remove a placement or spawn

For scenery, select it and press **Delete**. For a spawn, choose the row and click **Remove spawn**, or use the same action in the right-click menu. This removes the original entry immediately from the draft. **Ctrl+Z** restores it.
