# Build Codexia and take the ferry

Codexia is a robot-shaped island with two square eye pools, a long mouth pool and a flat grassy building site. If your project already contains it, enter `Codexia` in the **Map browser** to visit the clearing.

## Generate the island

1. Open a [practice copy](installation.md) of revision 289 Content. Finish any pending island first. To add the ferry, save or discard edits to Port Sarim (`m47_50`) before generating. Other squares can stay unsaved.
2. In **Map browser**, enter `m48_46` and press Enter. The original square contains only ocean. You can also [create a blocked ocean square](navigation.md#create-a-map-square) and leave its label blank. Generation needs a whole 64×64 square of flat, blocked water with no upper floors, scenery or spawns.
3. Choose **Edit → Generate Island**. Keep **Codexia**, **Robot head**, **Six fishing spots** and **Port Sarim ferry** for this example.
4. Adjust the beach, hills and clearing. **Randomize** changes the seed. Reusing the same seed and settings reproduces the terrain. The dashed outline marks the flat building site. The **Organic** shape varies the coastline and has no fishing pools.
5. Choose **Apply** for a 3D draft. The island faces north with a wooden pier and a boat at the south end. The six markers in the pools and the one on the dock are NPCs. **Ctrl+Z** removes the whole draft in one step. **Ctrl+Shift+Z** restores it.

![Generate Island preview with a robot head, three pools, six fishing spots and a central building site](../_static/images/codexia.png)

Use **Ctrl+S** to review the island, its map label and any supporting files. The island and Port Sarim appear under **Unsaved squares** when the ferry is enabled. **Save all changes** writes the entire review, including any other map edits, and reloads the project, clearing undo history. Keep a backup of the entire Content folder. Restoring only one map can leave the ferry pointing into the ocean.

With the defaults, search for `Codexia` after saving. The map should center on `3104, 2976`. Choose **Overhead view** and zoom out to see the whole face.

## Sail and fish

[Compile and play](building-and-playing.md) with the revision 289 integration. **Pack map** alone exports one square and omits the scripts and definitions. Use a members world for the ferry.

- At Port Sarim, follow the southern pier to the rowboat. Choose **Travel** on the **Island Ferryman** at `3027, 3210`. You arrive on Codexia at `3103, 2951`. Travel is free. The ferryman on the island dock takes you back.
- Stand beside an eye or the mouth. Each pool has one **Net / Bait** spot for shrimp, anchovies, sardines or herring and one **Lure / Bait** spot for trout, salmon or pike. Bring a small net for a first catch. Luring requires at least level 20 Fishing, a fly fishing rod and feathers. The fishing spots stay at their assigned tiles.
- Keep the landings and paths clear when building. The ferry uses one berth per project. If the berth is occupied, choose another island name and disable the ferry for additional islands. Fishing and the ferry depend on revision 289 definitions and scripts.

## Reshape the ground

Choose **Plane 0 → Edit → Sculpt terrain** or **Paint → Sculpt**. Choose a size from **1×1** to **9×9**. Drag and release to commit one stroke. **Esc** returns to Select.

| Mode | Result |
| --- | --- |
| Land or Sand | Replace the covering with grass or sand and clear terrain blocking. |
| Water | Set the water overlay, level the corners at sea level and block movement. |
| Raise or Lower | Change the height of each shared corner once by the chosen strength. |
| Flatten | Match the starting tile’s southwest corner. |
| Smooth | Move each corner toward the average of its neighbors, limited by strength. |

Height brushes leave water edges and the square boundary fixed. The Water brush needs its four corners inside the active square. A stroke that covers a fishing spot or blocks its last adjacent bank is rejected. [Remove the spawn](objects-and-spawns.md) before filling the pool. Check scenery and paths separately.

## Start a cottage

On the default 12×12 clearing, [paint](terrain-and-brushes.md) a 5×5 patch of `woodenfloor`. Switch to **Assets → Scenery** and choose `timberwall` and **1×1**. Place straight wall pieces along the edge, turn them with **R** and leave a doorway. Use **Plane 1** to place `thatched_timberroof` pieces above the room. You can also [copy groups of scenery](map-editing.md) from an existing house. Paint the floor separately.
