# Choose a layer and edit collision

Choose **Plane 0** on the toolbar to work on the ground or **Plane 1–3** for an upper floor. Layer tools target that plane, even through a roof or where you haven't painted a floor yet.

## Choose what a left-click does

In **World → Layers**, click a layer **name** to activate its tool and show the layer. The highlighted row tells you which layer you're editing. Click the **eye** to change visibility. Hiding the active layer or pressing **Esc** returns to **Select**.

| Layer | What to do next |
| --- | --- |
| Terrain | Pick a floor in Assets and [paint tiles](terrain-and-brushes.md). |
| Scenery | Pick scenery, press **R** to turn the preview and click or drag to place it. |
| NPC spawns | Choose a character and click once per [starting point](objects-and-spawns.md). |
| Ground items | Choose an item and click once per spawn. Each starts with a quantity of one. |
| Collision | Choose **Block** or **Clear** and click or drag across terrain. Choose **Inspect edges** to check one step or **Route** to preview a walk. |

Choosing a placeable asset directly also activates its layer. **Grid** and **Upper levels** only change the view. General **Select** and **Sample** still pick visible scenery first. Hold **Alt** while clicking to reach the floor beneath it.

## Right-click to pick one target

Right-click without dragging. The menu shows the coordinates and plane, then lists visible content on that plane with the active layer first. A right-drag still turns the camera.

1. On revision 289, visit `3225, 3232` in Lumbridge. Choose **Overhead view** and right-click the center of the tile.
2. Choose **Tree** (ID 1278), then **Rotate right**. Only the tree turns. The grass and any other selected objects stay put. Press **Ctrl+Z** to undo.
3. Try **Terrain** to inspect the tile or sample its underlay or overlay. For scenery, **Copy** copies one placement. Right-click a destination and choose **Paste here**. Use [group controls](map-editing.md) for multiple placements.

The row number distinguishes identical scenery and spawns. For a visible spawn, choose **Select and inspect** to [edit one entry](objects-and-spawns.md#edit-one-spawn). **Inspect definition** shows its shared asset. You can also sample the asset for placement or use **Remove spawn** to delete that row. Select a neighboring square to use its right-click editing actions or place spawns there. The floor, collision and scenery brushes work across boundaries directly.

Use **↑** and **↓** to move, **→** to open actions, **←** to go back and **Enter** to choose. Press **Esc** or click outside to dismiss the menu without changing tools.

## Block a path

1. Click **Collision**. Start with **Block** and **1×1**. Click an open path. A red square appears and **Inspector → Terrain → Block movement** is checked.
2. Choose **3×3** or **5×5** and drag to cover a wider area, including [several squares](terrain-and-brushes.md#try-a-four-square-junction). Release to apply. **Ctrl+Z** undoes the whole stroke.
3. Choose **Clear** and paint over the block. The red mark disappears. You can also change one tile with the checkbox or **right-click → Collision**.
4. [Review and save](saving.md) the map. [Playtest](building-and-playing.md) to check the route.

Red marks terrain blocks. Orange squares show solid scenery. Short bars with arrowheads mark wall edges and corners. Clearing terrain leaves walls and scenery in place.

The brush preserves height, floor settings and other flags. If a tile already has **Flags 32**, adding a block would exceed the map format's limit. The editor reports the problem and skips the whole stroke.

## Inspect a blocked step

1. On a practice copy of revision 289, visit `3201, 3212` on **Plane 0**. Choose **Overhead view**, then **Collision → Inspect edges**.
2. Click just inside the west side of the tile or choose **W** in the Inspector. The white arrow points to `3200, 3212`. The Inspector lists `castlewall` (ID 1911). Movement and projectiles are blocked in both directions.
3. Choose **Right** under that wall. The overlay previews the rotated wall. **After** shows an open step to the west. Choose **Cancel** or press **Esc** to leave the wall untouched. **Apply** makes one undoable edit.
4. To test overlapping blocks, leave the original wall in place. Choose **Block terrain → Apply**, then **Clear terrain → Apply**. The wall still blocks the step. Use **Ctrl+Z** to undo or [review and save](saving.md).

**Out** follows the arrow. **Back** checks the return step. Choose **Reverse step** to inspect the other direction. A terrain block prevents entry. A wall can block both ways. Click a corner to check a diagonal, which must also clear both adjoining steps. Dashed marks and **Unknown** mean a neighbor or definition is unavailable.

Switch **Movement** to **Projectiles** for violet projectile restrictions. The Inspector always reports both. It checks a single step for a one-tile actor using revision 289 rules. Use [Play](building-and-playing.md) for longer shots, scripted doors, temporary obstacles and moving characters.

**Jump to row** selects one placement, even in a stack or a neighboring square. **Replace wall** keeps the angle and shape and offers compatible scenery. **Remove** deletes only that placement. A shared scenery definition controls whether it blocks walking or projectiles. These fixes leave the definition and its other placements alone.

On bridges, the overlay shows the plane where collision takes effect. A bridge flag on plane 1 lowers collision by one plane at that tile. The Inspector identifies the original plane and applies the fix there. The ordinary **Block** and **Clear** brushes always paint the selected source plane.

## Preview a walking route

Check a path through your current edits before saving. The preview uses terrain and scenery on one effective plane, including bridge collision.

1. In revision 289, visit `3094, 3106` on Tutorial Island. Choose **Plane 0**, **Overhead view**, then **Collision → Route**.
2. Click `3094, 3106` and then `3094, 3111`. A cyan path connects the green start to the gold destination. The Inspector shows **Reachable · 5 steps**. A diagonal costs one step, just like a straight move.
3. Click the start again and try `3094, 3112`. Click the red cross or choose **Show obstacles**. The potted plant (`egypt_plantpotted`) blocks entry. The cross marks the first failed step on the direct line, even when the cyan path finds a detour.
4. For a wall or terrain block, open **Inspect edges** from the obstacle details. [Apply a fix](#inspect-a-blocked-step) or use **Clear** to open a gap. The route updates on Apply, brush release, undo and redo. Return to **Route** for details.

Choose **2×2** under **Actor size** to test a wider actor. Click the southwest corner of its footprint at both ends. Start on ground where the actor already fits. **Reverse** swaps the endpoints. Click another tile to begin a new route, choose **Clear route** to reset, or press **Esc** to clear the overlay and return to Select. Changing planes or hiding Collision also clears it.

**Search limit** sets a square around the start. The default is 128×128 tiles. Choose 64×64 or 32×32 to restrict detours. The entire footprint must stay inside the square.

| Result | What to try |
| --- | --- |
| Outside search limit | Move the start closer or increase the limit. |
| Unknown territory | Wait for nearby squares to load. A dashed cross marks an unknown step. Check for missing maps or unresolved scenery if the uncertainty remains. |
| Unreachable within search area | Inspect the first obstacle or increase the search area. A longer route might exist outside it. |

The preview never saves or edits a map. It requires the exact destination. Use [Play](building-and-playing.md) to check dynamic doors, NPCs, teleports and scripted movement.
