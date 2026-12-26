# Move, rotate and copy scenery and areas

A placement is one thing in the world, such as a tree outside a house. Moving it leaves other trees alone. [Definitions](definitions.md) control the design shared by many placements.

## Move one object

1. Choose **Select**, then click the object. If another object is in the way, pick the one you want under **Inspector → Tile contents**.
2. Press **M** and move the pointer over the destination. Press **R** to turn the preview a quarter turn if needed.
3. Click the destination. Check the new **X** and **Z** under **Transform**. Use the arrow keys to nudge the object by one tile.
4. Press **Ctrl+Z** to undo the last step or [review and save](saving.md).

For precise positioning, edit **X** or **Z** under **Transform**. In Select mode, **R** turns the selection immediately. The toolbar's **Rotate** tool turns each object you click.

## Move a group together

Select one object. Hold **Shift** and click more scenery on the map, in **World → Objects** or under **Tile contents**. The count above the map helps you check the group. Shift-click a second time to remove an object from it.

You can Shift-click scenery across square boundaries in the viewport. The last object you added is the pivot. It lands on the tile you click when you move the group. Press **R** to rotate the whole group around it, or **Delete** to remove the selected placements. One undo reverses a group change.

## Repeat a pattern

1. Select a group, such as two barrels. Press **Ctrl+C**, then **Ctrl+V**.
2. Check the **Paste** count. Point to an empty spot, rotate with **[** or **]**, then click to place a copy.
3. Click another tile to repeat. Press **Esc** to stop. The originals stay where they were.

Moves and copies keep spacing, shapes, turns and relative planes. You can move, rotate, nudge or paste a group across existing squares. The pivot determines the active square and the entire group stays selected. Reloading or opening a project clears the editor's clipboard.

A red placement would start in a missing square or outside planes 0–3. The whole operation is rejected. Large scenery belongs to the square containing its starting tile, even if the model extends beyond it. Check for overlaps. Press **Esc** to cancel a move while a destination loads.

## Copy or move a rectangular area

Use **Area** to copy a room with its furniture and floor. Both the selection and destination must fit inside the active 64×64 square on the same plane. Middle-drag to pan while using this tool.

1. Choose **Area** on the toolbar. Drag from one corner of the room to the opposite corner. Both tiles count. The blue diamond marks the first tile, which becomes the anchor.
2. Check the dimensions and counts. For a 3×5 room, expect **15 tiles**. Leave **Floors** and **Scenery** checked to include the floor and furniture. Choose any other layers you need, even if their eyes are off in **World**.
3. Choose **Copy**, then **Paste** (Ctrl+C, Ctrl+V). Move the pointer over the destination. The white diamond marks where the first tile will land. Press **R** to rotate clockwise. The preview now covers **5×3** tiles. Use **[** to turn back.
4. Check for overlap warnings, then click to place the room. Each click adds another copy. Press **Esc** to finish and **Ctrl+Z** to undo one copy. [Review and save](saving.md) when ready.

To move the room, choose **Move** or press **M** after selecting it. Click once to move the checked layers. You can overlap the original room or rotate it around the first corner by clicking the original anchor. **Back** cancels the preview. A red preview means the edit will be rejected as a whole.

| Layer | What happens |
| --- | --- |
| Floors | Replaces underlays and overlays, including empty materials. Overlay shapes turn with the room. Heights stay in place. |
| Terrain blocking | Copies blocked and open tiles. All other terrain flags stay in place. |
| Scenery | Includes every placement starting inside the rectangle. Large models may extend beyond it. |
| NPCs and Items | Adds every spawn, including duplicates and original item quantities. Small green diamonds mark spawn tiles in the preview. |

Placements stack when their starting tiles are occupied. The warning counts occupied destination tiles. Check large models visually for other overlaps. A move clears the checked layers at the source before placing the captured room. Each tile can hold up to 255 NPC entries and 255 item entries.

**Esc** clears the rectangle. To reuse the last copy, choose **Area** and **Paste** again. Changing square or plane, discarding map edits or reopening the project clears the area clipboard. The scenery group clipboard is separate.

## Save and reuse a prefab

A prefab is a named snapshot of a rectangular selection. It stays in your local editor library after you close LostEngine. Each Content folder and revision has a separate library. Moving or copying the folder gives it a different library.

1. Choose **Area** and drag around a cottage. Start at the corner you want to use as the anchor. Check the layers to include. For a furnished room, keep **Floors** and **Scenery** checked.
2. Choose **Save prefab**, enter `Cottage` and click **Save**. The **Prefabs** tab opens below the map. Check the dimensions and layers. The small map shows the anchor as a white diamond, scenery in gold, blocking in red, NPCs in green and items in blue.
3. Reopen the same project and revision. Go to the destination square and plane, open **Prefabs**, search for `Cottage` and click **Place**. Press **[** or **]** to rotate. A 3×5 cottage turns into a 5×3 footprint. Keep it inside the active square.
4. Click two destinations and press **Esc**. Expect two independent copies at the existing terrain heights. **Ctrl+Z** removes the last copy. [Review and save](saving.md) to keep your map edits.

Use the pencil to rename a prefab, the two sheets to duplicate it or the bin to delete it after confirmation. Names must be unique ignoring case and contain 1–80 characters after trimming. Library changes take effect immediately, even when you capture an unsaved map edit. Map undo and discard leave the library alone. Deleting a prefab leaves placed copies intact.

If a checked layer has an unknown ID, fix the definition or uncheck that layer before saving. **Place** is disabled when a saved symbol is missing or its current ID cannot fit the map format. Restore the symbol and its pack entry, then choose **File → Reload project**. If you intended to rename the symbol, capture a new prefab with the updated definition. Unreadable entries are skipped with a warning.
