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

## Look under scenery or roofs

Press **G** to show tile edges. Hold **Alt** and click the ground beneath an object to inspect that tile. Use **Tile contents** to pick a particular object when several overlap.

In **World → Layers**, turn off **Upper levels** to see under roofs. Use the **Plane** menu on the top toolbar to view a specific level from 0 to 3. Plane 0 is ground level. The separate **Plane** field under **Transform** moves selected scenery, so use the toolbar when you just want to look.

Click the eye beside **Collision** to preview movement blocks. Click the name to [paint collision](layers.md). Right-click the map to choose among visible targets on the selected plane. After moving a wall or placing scenery near a path, [try walking through the area](building-and-playing.md) to check the result.
