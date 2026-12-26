# Move, rotate and copy scenery

A placement is one thing in the world, such as a tree outside a house. Moving it leaves other trees alone. [Definitions](definitions.md) control the design shared by many placements.

## Move one object

1. Choose **Select**, then click the object. If another object is in the way, pick the one you want under **Inspector → Tile contents**.
2. Press **M** and move the pointer over the destination. Press **R** to turn the preview a quarter turn if needed.
3. Click the destination. Check the new **X** and **Z** under **Transform**. Use the arrow keys to nudge the object by one tile.
4. Press **Ctrl+Z** to undo the last step or [review and save](saving.md).

For precise positioning, edit **X** or **Z** under **Transform**. In Select mode, **R** turns the selection immediately. The toolbar's **Rotate** tool turns each object you click.

## Move a group together

Select one object. Hold **Shift** and click more scenery on the map, in **World → Objects** or under **Tile contents**. The count above the map helps you check the group. Shift-click a second time to remove an object from it.

The last object you added is the pivot. It lands on the tile you click when you move the group. Press **R** to rotate the whole group around it, or **Delete** to remove the selected placements. One undo reverses a group change.

## Repeat a pattern

1. Select a group, such as two barrels. Press **Ctrl+C**, then **Ctrl+V**.
2. Check the **Paste** count. Point to an empty spot, rotate with **[** or **]**, then click to place a copy.
3. Click another tile to repeat. Press **Esc** to stop. The originals stay where they were.

Copies keep their spacing, shapes and turns. Select a tile in another square, then press **Ctrl+V** to paste there. Both squares can have unsaved changes. Each placement group must fit inside one square. Reloading or opening a project clears the editor's clipboard.

A red preview means a placement would start outside the active square or beyond planes 0–3. Move the group farther from the edge. Check large objects for overlaps even when their starting tiles fit.
