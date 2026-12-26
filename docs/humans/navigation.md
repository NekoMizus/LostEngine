# Explore the map

Choose **Select** before you explore. The middle of the editor shows a 3D view, sometimes called the viewport.

## Move the camera

- Hold the left mouse button and drag to slide across the map. Middle-drag works even with a brush active.
- Hold the right button and drag to look around your location. Scroll to zoom.
- Press **W**, **A**, **S** or **D** to move in small steps. Hold **Shift** for larger steps.
- Click the compass to put north at the top of the map. The center, tilt and zoom stay the same.
- Select a tree and press **F** to bring it to the center. Choose **View → Reset camera** to restore the starting angle around your selection.

## Go to a specific place

1. On the left, click **Area, square or X, Z** under **Map browser**.
2. Type `Lumbridge` to find an area, `m50_50` to find a map square or `3225, 3232` to find an exact tile. Click a result or press Enter for the first match.
3. Check the filename and coordinates at the bottom of the window. The map browser takes you to ground level.

Each map square contains 64 by 64 tiles per level. The editor loads neighboring squares in the background as you move, rotate or zoom out. It keeps nearby terrain ready for the return trip. After a large jump, distant terrain may take a moment to appear. Areas without map files stay empty.

Try zooming out over Lumbridge and holding **Shift+D**. The view travels east when north is up. The filename in the status bar stays on your active square, and your edits and undo history stay intact. Press **F** to return to your selection. You can paint floors, collision or scenery directly on neighboring squares. After a stroke the Inspector follows the final brush center for terrain and collision, or the first placement for scenery. Select a tile or use the Map browser to switch squares manually. Your changes stay in memory. Click an entry under **Unsaved squares** to return to an edit. [Review and save](saving.md) the squares together.

## Create a map square

Use **+** beside **Map browser** to extend an open Content project. Save or discard any map drafts first. Try this on a [practice copy](installation.md) of revision 289.

1. Click **Create square** and enter **Square X** `36` and **Square Z** `47`. These are square numbers. The new file `maps/m36_47.jm2` covers world X 2304–2367 and Z 3008–3071. Choose another unused pair if it already exists.
2. Choose **Flat grass** for walkable ground or **Blocked ocean** for [island generation](islands.md). Both start at sea level on plane 0 with no scenery or spawns. Both need the grassland floor. Ocean also needs water.
3. Check the north-up preview. Each strip shows 64 neighboring tiles. Orange marks higher ground. The table counts higher tiles and transitions between land and water. Empty edges have no neighbor. Creation leaves existing squares alone, so the border may slope.
4. Optionally enter a unique label such as `West Bay`. Start with a letter and use up to 24 letters, digits, spaces or hyphens. Leave the label blank if you want to name the island later.
5. Choose **Review changes**. Expand the new file to read its terrain. Check the archive IDs for revision 244 and later and the label if supplied. **Back** keeps your inputs. **Cancel** or **Esc** exits without writing.
6. Click **Create square** to write the files and reload. Expect `m36_47` at X 2336, Z 3040 on plane 0. Search for your label or choose **Pack map** to export four streams.

Reload clears undo history. Keep a backup before creating a square. If a file changes during review, check the conflicting file and review again. If rollback reports any paths, inspect them before reloading. Creation requires a filesystem that supports hard links in the maps folder.

The editor accepts whole square coordinates from 0 to 255. For revision 289 playtests, stay within X 0–99 and Z 0–254. The bundled compiler omits squares outside those bounds from the client index.

## Look under scenery or roofs

Press **G** to show tile edges. Hold **Alt** and click the ground beneath an object to inspect that tile. Use **Tile contents** to pick a particular object when several overlap.

In **World → Layers**, turn off **Upper levels** to see under roofs. Use the **Plane** menu on the top toolbar to view a specific level from 0 to 3. Plane 0 is ground level. The separate **Plane** field under **Transform** moves selected scenery, so use the toolbar when you just want to look.

Click the eye beside **Collision** to preview movement blocks. Click the name to [paint collision](layers.md), [preview a walking route](layers.md#preview-a-walking-route) or [inspect a blocked step](layers.md#inspect-a-blocked-step). Right-click the map to choose among visible targets on the selected plane. After moving a wall or placing scenery near a path, [try walking through the area](building-and-playing.md) to check the result.
