# Build Codexia and take the ferry

Codexia is a robot-shaped island with two square eye pools, a long mouth pool and a flat grassy building site. If your project already contains it, enter `Codexia` in the **Map browser** to visit the clearing.

## Generate the island

1. Open a [practice copy](installation.md) of revision 289 Content. Finish any pending island first. To add the ferry, save or discard edits to Port Sarim (`m47_50`) before generating. Other squares can stay unsaved.
2. In **Map browser**, enter `m48_46` and press Enter. The original square contains only ocean. You can also [create a blocked ocean square](navigation.md#create-a-map-square) and leave its label blank. Generation needs a whole 64×64 square of flat, blocked water with no upper floors, scenery or spawns.
3. Choose **Edit → Generate Island**. Keep **Codexia**, **Robot head**, **Six fishing spots** and **Port Sarim ferry** for this example.
4. Adjust the beach, hills and clearing. **Randomize** changes the seed. Reusing the same seed and settings reproduces the terrain. The dashed outline marks the flat building site. The **Organic** shape varies the coastline and has no fishing pools.
5. Choose **Apply** for a 3D draft. The island faces north with a wooden pier and a boat at the south end. The six markers in the pools and the one on the dock are NPCs. **Ctrl+Z** removes the whole draft in one step. **Ctrl+Shift+Z** restores it.

![Generate Island preview with a robot head, three pools, six fishing spots and a central building site](../_static/images/codexia.png)

Use **Ctrl+S** to review the island, its map label and any supporting files. The island and Port Sarim appear under **Unsaved squares** when the ferry is enabled. **Save all changes** writes the entire review, including any other map edits, and reloads the project, clearing undo history. [Restore the saved batch](saving.md#restore-a-saved-batch) to reverse all those files together. Restoring only one map can leave the ferry pointing into the ocean.

With the defaults, search for `Codexia` after saving. The map should center on `3104, 2976`. Choose **Overhead view** and zoom out to see the whole face.

## Sail and fish

[Compile and play](building-and-playing.md) with the revision 289 integration. **Pack map** alone exports one square and omits the scripts and definitions. Use a members world for the ferry.

- At Port Sarim, follow the southern pier to the rowboat. Choose **Travel** on the **Island Ferryman** at `3027, 3210`. You arrive on Codexia at `3103, 2951`. Travel is free. The ferryman on the island dock takes you back.
- Stand beside an eye or the mouth. Each pool has one **Net / Bait** spot for shrimp, anchovies, sardines or herring and one **Lure / Bait** spot for trout, salmon or pike. Bring a small net for a first catch. Luring requires at least level 20 Fishing, a fly fishing rod and feathers. The fishing spots stay at their assigned tiles.
- Keep the landings and paths clear when building. The ferry uses one berth per project. If the berth is occupied, choose another island name and disable the ferry for additional islands. Fishing and the ferry depend on revision 289 definitions and scripts.

## Reshape the ground

Choose **Plane 0 → Edit → Sculpt terrain** or **Paint → Sculpt**. Start with the **3×3** square Land brush or choose **1×1**, **5×5**, **9×9**, **15×15** or **31×31**. Choose **Circle** to round the footprint. The brush can cross existing map squares.

Hover to preview the tiles. Dots mark the ground corners used by height and Water brushes. Drag and release to apply one stroke. Doubling back keeps the strongest effect at each corner. **Ctrl+Z** undoes the entire stroke. **Esc** returns to Select.

| Mode | Result |
| --- | --- |
| Land or Sand | Replace the covering with grass or sand and clear terrain blocking. |
| Water | Set the water overlay, level the corners at sea level and block movement. |
| Raise or Lower | Change the height of each shared corner once by the chosen strength. |
| Flatten | Match the starting tile’s southwest corner. |
| Smooth | Move each corner toward the average of its neighbors, limited by strength. |

For **Raise** and **Lower**, turn on **Linear falloff** to taper the effect away from the center of the brush. Larger, brighter dots indicate stronger changes. Strength ranges from 1 to 16. Small changes round to zero near the edge. Turn falloff off for an even change.

Gray dots mark corners protected by water. Water can level corners in a neighboring square even with a **1×1** brush. A stroke that fills a fishing spot or blocks its last adjacent walkable bank is rejected. [Remove the spawn](objects-and-spawns.md) before filling the pool. Check scenery and paths separately.

Blue marks a preview waiting for map data. You can release while it loads or press **Esc** to cancel. A red preview signals an invalid stroke. If a required square is missing, move inward or reduce the brush size. Smooth also needs the corners just outside the brush.

### Raise a hill across four squares

1. In a practice copy of revision 289, go to `3263, 3263`. Choose **Overhead view** and zoom out until you can see the surrounding fields.
2. Choose **Edit → Sculpt terrain → Raise**, **Circle** and **31×31**. Enable **Linear falloff** and set **Strength** to 16.
3. Click once at the center of the view. Look for four entries under **Unsaved squares**. Use **Reset perspective** to inspect the slope across the junction.
4. Press **Ctrl+Z** once to remove the hill or **Ctrl+S** to [review the maps together](saving.md).

## Start a cottage

Build a 5×7 cottage in the middle of the default 12×12 clearing. You can also use a [flat grass square](navigation.md#create-a-map-square).

1. Choose **Plane 0** and **Overhead view**, then **Room** on the toolbar or **Edit → Build room**.
2. In revision 289, keep **289 Timber Cottage**. This preset uses `woodenfloor`, `timberwall`, an open gap and `thatched_timberroof`. It appears only when the project contains the required assets and shapes.
3. Drag between opposite corner tiles. Both count toward the dimensions. For Codexia in `m48_46`, try `3102, 2973` to `3106, 2979`.
4. Click a straight wall tile, for example `3104, 2973` on the south wall. A green diamond marks the opening. Click another straight segment to move it. **Hide preview roof** lets you inspect the walls without removing the roof.
5. Check for **35 tiles · 19 wall pieces · 35 roof pieces**. Choose **Apply**. Turn on **Show upper levels** to see the roof on plane 1. **Ctrl+Z** removes the whole cottage. [Review and save](saving.md) before using [Play](building-and-playing.md). Walk through the gap and the roof should disappear above you.

**Redraw** keeps your materials and clears the outline. **Cancel** or **Esc** leaves the draft untouched. Switching tools, squares or planes also ends the preview.

### Choose materials and resolve conflicts

Type part of a symbol in the Room builder and choose a match. The floor covers the full rectangle. An overlay keeps the underlying ground, while an underlay replaces both visible layers. **Doorway** accepts a nonblocking straight piece without actions. Clear it for a gap. Clear **Roof** for an open top, including on plane 3. Add furniture separately.

Red marks a conflict. Read the explanation in the inspector. Use a flat area at least 3×3 with no blocked tiles, bridges or overlapping scenery. Leave one tile along the north and east edges of the square for the foundation corners. Keep the tile outside the opening clear and inside the square. On upper planes it also needs a floor. A roof needs an empty plane immediately above at normal height. [Flatten uneven ground](#reshape-the-ground) before drawing.

The tool preserves heights, spawns and unrelated tile flags. It checks the immediate approach to the doorway. Check longer routes, nearby spawns and any custom scenery in Play.
