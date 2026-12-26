# Paint floors and use brushes

A tile can have a base floor (an **underlay**) and a covering (an **overlay**). A path over grass is a useful way to picture the two layers.

To change heights across several tiles or turn water into walkable ground, use [Sculpt terrain](islands.md#reshape-the-ground).

## Extend an existing path

1. Press **G** to see the tiles. Choose **Sample** or press **I**.
2. Hold **Alt** and click a tile on the path. LostEngine picks the overlay if present, otherwise the underlay. Check that **Paint** is active.
3. Choose **1×1** above the map for a narrow path. Hover over a nearby tile to preview where the brush will land.
4. Hold the left button, drag across a few tiles and release. Inspect the result. Press **Ctrl+Z** once to undo the entire stroke.
5. Press **Esc** to return to selection.

![A 3 by 3 brush selected in the top left, with a patch of tiles highlighted near the wall](../_static/images/brush.png)

## Choose a different floor

In **Assets**, choose **Floors** and click a floor. Its design determines which layer it paints. Painting an underlay can leave an existing overlay covering it. To check, return to **Select**, Alt-click the tile and scroll to **Terrain** in the Inspector.

**Underlay** and **Overlay** show the floor numbers stored on the tile. Zero clears that layer. **Shape** and **Rotation** affect the overlay. **Height** changes the ground and **Flags** hold game settings. Leave unfamiliar values alone until you've checked nearby tiles.

## Cover a larger area

Choose **3×3** or **5×5** to cover a wider strip. Floor, collision and scenery brushes cross existing square edges. They fill in skipped tiles and visit each tile once per stroke, even when you double back. Middle-drag to pan without applying the brush.

Scenery uses the same brush sizes. Sampling scenery with a normal click keeps its shape and rotation. A **5×5** brush can add 25 objects in one click. Use **1×1** for large trees or buildings to avoid overlaps.

## Try a four-square junction

1. In a practice copy of revision 289, go to `3263, 3263`. Choose **Overhead view**, turn on the grid with **G** and select **Collision → Block** with **3×3**.
2. Drag from the center tile one tile northeast to `3264, 3264`. Release. On the original map this blocks 14 tiles and lists four entries under **Unsaved squares**.
3. Press **Ctrl+Z** once to undo all four or [review and save](saving.md) the changes together.

Blue marks a preview waiting for map data. If you release while squares are loading, the editor applies the stroke once they are ready. Press **Esc** to cancel. A missing square or a read error rejects the entire stroke. Use a smaller brush near the edge of the mapped world. For a larger footprint, [sculpt terrain](islands.md#reshape-the-ground) with square or circular brushes up to **31×31** on plane 0.

## Generate a biome

Use **Generate Biome** to grow a forest or vary the ground in a meadow. It works on hills as well as flat ground and keeps the existing heights.

1. On plane 0, choose **Area** and drag a rectangle inside one square. Try **17×13** tiles on a [new grass square](navigation.md#create-a-map-square). Choose **Generate Biome** in Area options or the **Edit** menu. The copy and move checkboxes have no effect here.
2. Try the **Forest** defaults in revision 289. Seed **289** mixes `grassland`, `muddygrass` and `lightgrass` in patches with weights **60**, **25** and **15**. The generator tries a tree, oak or fern on about **12%** of open tiles and leaves at least **1** empty tile between scenery footprints, including diagonally.
3. Read the preview with north up. Outlined boxes show proposed scenery. Blue marks water and grey marks other protected tiles. Drag across the preview to reserve an orange clearing for a trail or building. Start on orange to erase, or choose **Clear markings**. Expect the clearing to stay free of new floors and scenery as you change the seed.
4. Choose **Randomize** to try another layout. Search for a symbol and click a result to add it. Click **×** beside an entry to remove it. For a meadow without new scenery, set density to **0**. To keep the existing floors everywhere, remove all underlays and use a positive density.
5. Check the counts. Density controls how often the generator tries a placement. Large objects, spacing and protected tiles can reduce the final count. **Reset to Forest** restores the preset and clears the markings. **Cancel** or **Esc** returns to your selection without an edit.
6. Choose **Apply**. Expect one unsaved square with the new patch. **Ctrl+Z** removes the whole patch in one step. [Review and save](saving.md) to keep it.

Water, overlays, blocked tiles, bridges, existing scenery, NPCs, ground items and banks beside fishing spots are protected, even on hidden layers. Mark any paths made entirely from underlays yourself. The editor checks nearby squares for overhanging scenery and fishing spots. New scenery must fit entirely inside your selection. If everything is protected, **Apply** stays disabled.

The palette uses compatible symbols from the open project. Replace any missing Forest entries with local choices. To reproduce a patch, use the same original map, world coordinates, seed, palettes, settings and clearings. Only the resulting floors and scenery are saved.
